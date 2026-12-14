import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBashCheckoutHandler, createBashWebhookHandler } from './bash-handler.js'

function fakeRes() {
  return {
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
}

const now = new Date('2027-01-15T12:00:00Z')

function fakeStore(overrides = {}) {
  const calls = { released: [], attached: [], reserved: [] }
  const store = {
    calls,
    async reserveTicket(args) {
      calls.reserved.push(args)
      if (overrides.reserve) return overrides.reserve(args)
      return { status: 'reserved', orderId: 'order-1', tierLabel: 'Early bird', baseCad: 20, chargeCad: 20.91 }
    },
    async attachSession(orderId, sessionId) {
      calls.attached.push({ orderId, sessionId })
    },
    async releaseOrder(orderId) {
      calls.released.push(orderId)
    },
    async markPaid() {
      return overrides.markPaid ?? { status: 'paid' }
    }
  }
  return store
}

const baseDeps = (overrides = {}) => ({
  store: fakeStore(overrides.store),
  findPromoCode: overrides.findPromoCode ?? (async () => null),
  createSession: overrides.createSession ?? (async () => ({ id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_test_1' })),
  getSiteUrl: () => 'https://festivall.ca',
  now: () => now,
  logError: () => {}
})

const post = (body) => ({ method: 'POST', body, get: () => undefined })

test('rejects malformed ID codes before touching the store', async () => {
  const deps = baseDeps()
  const res = fakeRes()
  await createBashCheckoutHandler(deps)(post({ id_code: 'bad!' }), res)
  assert.equal(res.statusCode, 400)
  assert.equal(deps.store.calls.reserved.length, 0)
})

test('rejects an ID code that is neither a Reunion participant nor a signed DJ', async () => {
  const res = fakeRes()
  await createBashCheckoutHandler(baseDeps())(post({ id_code: 'abcde' }), res)
  assert.equal(res.statusCode, 400)
})

test('reserves at the discounted price for a valid Reunion code and creates a Stripe session', async () => {
  let sessionParams
  const deps = baseDeps({
    findPromoCode: async () => 'reunion',
    createSession: async (params) => {
      sessionParams = params
      return { id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_test_1' }
    }
  })
  const res = fakeRes()
  await createBashCheckoutHandler(deps)(post({ id_code: 'ABCDE' }), res)

  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, { url: 'https://checkout.stripe.test/cs_test_1' })
  assert.equal(deps.store.calls.reserved[0].promoCode, 'abcde')
  assert.equal(deps.store.calls.reserved[0].promoKind, 'reunion')
  assert.equal(sessionParams.metadata.kind, 'bash_ticket')
  assert.equal(sessionParams.client_reference_id, 'order-1')
  assert.equal(sessionParams.line_items[0].price_data.unit_amount, 2091)
  assert.equal(sessionParams.success_url, 'https://festivall.ca/bash/success?session_id={CHECKOUT_SESSION_ID}')
  assert.equal(sessionParams.cancel_url, 'https://festivall.ca/bash/tickets?cancelled=1')
  assert.equal(sessionParams.expires_at, Math.floor(now.getTime() / 1000) + 31 * 60)
  assert.deepEqual(deps.store.calls.attached, [{ orderId: 'order-1', sessionId: 'cs_test_1' }])
})

test('returns 409 when the Reunion code was already used', async () => {
  const res = fakeRes()
  const deps = baseDeps({
    findPromoCode: async () => 'reunion',
    store: { reserve: async () => ({ status: 'code_used' }) }
  })
  await createBashCheckoutHandler(deps)(post({ id_code: 'abcde' }), res)
  assert.equal(res.statusCode, 409)
})

test('returns 409 when sold out', async () => {
  const res = fakeRes()
  await createBashCheckoutHandler(baseDeps({ store: { reserve: async () => ({ status: 'sold_out' }) } }))(post({}), res)
  assert.equal(res.statusCode, 409)
})

test('releases the seat when Stripe session creation fails', async () => {
  const deps = baseDeps({
    createSession: async () => {
      throw new Error('stripe down')
    }
  })
  const res = fakeRes()
  await createBashCheckoutHandler(deps)(post({}), res)
  assert.equal(res.statusCode, 502)
  assert.deepEqual(deps.store.calls.released, ['order-1'])
})

test('rejects non-POST requests', async () => {
  const res = fakeRes()
  await createBashCheckoutHandler(baseDeps())({ method: 'GET', body: {}, get: () => undefined }, res)
  assert.equal(res.statusCode, 405)
})

const webhookRequest = (event) => ({ method: 'POST', rawBody: 'raw', get: () => 'sig', body: event })

test('marks a paid Bash ticket and acknowledges Stripe', async () => {
  const seen = []
  const handler = createBashWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          payment_status: 'paid',
          amount_total: 2091,
          metadata: { kind: 'bash_ticket', order_id: 'order-1' },
          customer_details: { email: 'buyer@example.com' }
        }
      }
    }),
    store: {
      markPaid: async (orderId, data) => {
        seen.push({ orderId, ...data })
        return { status: 'paid' }
      }
    },
    logError: () => {}
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(seen, [{ orderId: 'order-1', sessionId: 'cs_test_1', amountTotalCents: 2091, email: 'buyer@example.com' }])
})

test('calls onPaid once with the buyer details after the ticket is marked paid', async () => {
  const paid = []
  const handler = createBashWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_2',
          payment_status: 'paid',
          amount_total: 2091,
          metadata: { kind: 'bash_ticket', order_id: 'order-2' },
          customer_details: { email: 'buyer@example.com', name: 'Buyer' }
        }
      }
    }),
    store: { markPaid: async () => ({ status: 'paid' }) },
    onPaid: async (details) => paid.push(details),
    logError: () => {}
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(paid, [{ orderId: 'order-2', email: 'buyer@example.com', name: 'Buyer' }])
})

test('does not call onPaid for duplicate webhook deliveries', async () => {
  let called = false
  const handler = createBashWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_test_3', payment_status: 'paid', amount_total: 2091, metadata: { kind: 'bash_ticket', order_id: 'order-3' } } }
    }),
    store: { markPaid: async () => ({ status: 'duplicate' }) },
    onPaid: async () => { called = true },
    logError: () => {}
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 200)
  assert.equal(called, false)
})

test('still acknowledges Stripe when the ticket email fails, so the webhook is not retried', async () => {
  const errors = []
  const handler = createBashWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_test_4', payment_status: 'paid', amount_total: 2091, metadata: { kind: 'bash_ticket', order_id: 'order-4' } } }
    }),
    store: { markPaid: async () => ({ status: 'paid' }) },
    onPaid: async () => { throw new Error('relay down') },
    logError: (error) => errors.push(error.message)
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(errors, ['relay down'])
})

test('ignores sessions from other products', async () => {
  let marked = false
  const handler = createBashWebhookHandler({
    constructEvent: () => ({
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_other', payment_status: 'paid', metadata: { kind: 'ticket' } } }
    }),
    store: {
      markPaid: async () => {
        marked = true
        return { status: 'paid' }
      }
    },
    logError: () => {}
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 200)
  assert.equal(marked, false)
})

test('rejects webhooks with an invalid signature', async () => {
  const handler = createBashWebhookHandler({
    constructEvent: () => {
      throw new Error('bad sig')
    },
    store: { markPaid: async () => ({ status: 'paid' }) },
    logError: () => {}
  })
  const res = fakeRes()
  await handler(webhookRequest({}), res)
  assert.equal(res.statusCode, 400)
})
