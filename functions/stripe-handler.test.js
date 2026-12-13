import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStripeCheckoutHandler, createStripeWebhookHandler } from './stripe-handler.js'

function fakeRes() {
  const res = {
    statusCode: 200,
    body: undefined,
    headers: {},
    set(name, value) {
      this.headers[name] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
    send(payload) {
      this.body = payload
      return this
    }
  }
  return res
}

const participant = (order) => ({
  contact: { fullname: 'Test Person', email: 'test@example.com' },
  order
})

function fakeStore({ participant: p = null, promo = null } = {}) {
  const calls = { ticketCheckout: [], mealCheckout: [] }
  return {
    calls,
    getParticipant: async () => p,
    getPromo: async () => promo,
    recordTicketCheckout: async (idCode, data) => calls.ticketCheckout.push({ idCode, ...data }),
    recordMealCheckout: async (idCode, entry) => calls.mealCheckout.push({ idCode, entry })
  }
}

const logError = () => {}

test('checkout rejects a malformed ID code before touching the store', async () => {
  const store = fakeStore()
  const handler = createStripeCheckoutHandler({ createSession: async () => ({}), store, getSiteUrl: () => 'https://x', logError })
  const res = fakeRes()
  await handler({ method: 'POST', body: { kind: 'ticket', id_code: 'BAD!!' } }, res)
  assert.equal(res.statusCode, 400)
})

test('checkout refuses orders that are already paid', async () => {
  const store = fakeStore({ participant: participant({ paid: true, payment_type: 'stripe' }) })
  const handler = createStripeCheckoutHandler({ createSession: async () => ({}), store, getSiteUrl: () => 'https://x', logError })
  const res = fakeRes()
  await handler({ method: 'POST', body: { kind: 'ticket', id_code: 'abc12' } }, res)
  assert.equal(res.statusCode, 409)
})

test('ticket checkout charges the server-computed amount and records the session', async () => {
  let sent
  const store = fakeStore({
    participant: participant({ paid: false, payment_type: 'stripe', ticket_type: 'Weekend Pass', ticket_quantity: 1 })
  })
  const handler = createStripeCheckoutHandler({
    createSession: async (params) => {
      sent = params
      return { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/cs_test_1' }
    },
    store,
    getSiteUrl: () => 'https://festivall.ca',
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', body: { kind: 'ticket', id_code: 'abc12' } }, res)

  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, { url: 'https://checkout.stripe.com/c/cs_test_1' })
  assert.equal(sent.line_items[0].price_data.unit_amount, 20629)
  assert.equal(sent.metadata.kind, 'ticket')
  assert.equal(sent.client_reference_id, 'abc12')
  assert.match(sent.success_url, /^https:\/\/festivall\.ca\/reunion-stripe-success\?kind=ticket&id_code=abc12&session_id=\{CHECKOUT_SESSION_ID\}$/)
  assert.equal(sent.cancel_url, 'https://festivall.ca/reunion-stripe-failure?kind=ticket&id_code=abc12')
  assert.deepEqual(store.calls.ticketCheckout, [{ idCode: 'abc12', sessionId: 'cs_test_1', chargeCad: 206.29 }])
})

test('ticket checkout rejects orders not set to card payment', async () => {
  const store = fakeStore({
    participant: participant({ paid: false, payment_type: 'etransfer', ticket_type: 'Day Pass', ticket_quantity: 1 })
  })
  const handler = createStripeCheckoutHandler({ createSession: async () => ({}), store, getSiteUrl: () => 'https://x', logError })
  const res = fakeRes()
  await handler({ method: 'POST', body: { kind: 'ticket', id_code: 'abc12' } }, res)
  assert.equal(res.statusCode, 400)
})

test('meal checkout creates a pending entry tied to the Stripe session', async () => {
  let sent
  const store = fakeStore({ participant: participant({ paid: false }) })
  const handler = createStripeCheckoutHandler({
    createSession: async (params) => {
      sent = params
      return { id: 'cs_meal_1', url: 'https://checkout.stripe.com/c/cs_meal_1' }
    },
    store,
    getSiteUrl: () => 'https://festivall.ca',
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', body: { kind: 'meal', id_code: 'abc12', meal_quantity: 2 } }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(sent.line_items[0].price_data.unit_amount, 3121)
  assert.equal(store.calls.mealCheckout[0].entry.stripe_session_id, 'cs_meal_1')
  assert.equal(store.calls.mealCheckout[0].entry.status, 'pending')
  assert.equal(store.calls.mealCheckout[0].entry.fiat_total, 31.21)
})

test('webhook rejects invalid signatures', async () => {
  const handler = createStripeWebhookHandler({
    constructEvent: () => {
      throw new Error('bad signature')
    },
    store: fakeStore(),
    deliverTicket: async () => {},
    deliverMeal: async () => {},
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', rawBody: Buffer.from('{}'), get: () => 'sig' }, res)
  assert.equal(res.statusCode, 400)
})

test('webhook delivers a ticket once payment is marked paid', async () => {
  const delivered = []
  const marked = []
  const store = {
    markTicketPaid: async () => ({ status: 'paid', participant: participant({}), shouldDeliver: true }),
    markTicketDelivered: async (idCode) => marked.push(idCode)
  }
  const event = {
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_1',
        payment_status: 'paid',
        metadata: { kind: 'ticket', id_code: 'abc12' }
      }
    }
  }
  const handler = createStripeWebhookHandler({
    constructEvent: () => event,
    store,
    deliverTicket: async (args) => delivered.push(args),
    deliverMeal: async () => {},
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', rawBody: Buffer.from('{}'), get: () => 'sig' }, res)

  assert.equal(res.statusCode, 200)
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].idCode, 'abc12')
  assert.deepEqual(marked, ['abc12'])
})

test('webhook retries do not resend tickets that were already delivered', async () => {
  let delivered = 0
  const store = {
    markTicketPaid: async () => ({ status: 'paid', participant: participant({}), shouldDeliver: false }),
    markTicketDelivered: async () => {}
  }
  const handler = createStripeWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { kind: 'ticket', id_code: 'abc12' } } }
    }),
    store,
    deliverTicket: async () => {
      delivered += 1
    },
    deliverMeal: async () => {},
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', rawBody: Buffer.from('{}'), get: () => 'sig' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(delivered, 0)
})

test('webhook returns 500 on processing failure so Stripe retries', async () => {
  const store = {
    markTicketPaid: async () => {
      throw new Error('firestore down')
    }
  }
  const handler = createStripeWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_1', payment_status: 'paid', metadata: { kind: 'ticket', id_code: 'abc12' } } }
    }),
    store,
    deliverTicket: async () => {},
    deliverMeal: async () => {},
    logError
  })
  const res = fakeRes()
  await handler({ method: 'POST', rawBody: Buffer.from('{}'), get: () => 'sig' }, res)
  assert.equal(res.statusCode, 500)
})
