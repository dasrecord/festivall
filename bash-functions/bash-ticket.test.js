import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTicketHandler } from './bash-ticket.js'

const fakeRes = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code
    return this
  },
  json(payload) {
    this.body = payload
    return this
  },
})

const ID = 'abcdefghijklmnopqrst'

test('returns ticket details for a paid order without private fields', async () => {
  const handler = createTicketHandler({
    getTicket: async (id) => (id === ID ? { tierLabel: 'Early bird', checkedInAt: null } : null),
  })
  const res = fakeRes()
  await handler.ticket({ method: 'GET', query: { id: ID } }, res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, {
    id: ID,
    tierLabel: 'Early bird',
    admitCount: 1,
    checkedIn: false,
    drinksPurchased: 0,
    drinksLeft: 0,
  })
})

test('reports check-in status', async () => {
  const handler = createTicketHandler({
    getTicket: async () => ({ tierLabel: 'Regular', checkedInAt: new Date() }),
  })
  const res = fakeRes()
  await handler.ticket({ method: 'GET', query: { id: ID } }, res)
  assert.equal(res.body.checkedIn, true)
})

test('404s on malformed IDs without touching the store', async () => {
  let called = false
  const handler = createTicketHandler({
    getTicket: async () => {
      called = true
      return null
    },
  })
  const res = fakeRes()
  await handler.ticket({ method: 'GET', query: { id: '../etc' } }, res)
  assert.equal(res.statusCode, 404)
  assert.equal(called, false)
})

test('404s for unknown or unpaid orders', async () => {
  const handler = createTicketHandler({ getTicket: async () => null })
  const res = fakeRes()
  await handler.ticket({ method: 'GET', query: { id: ID } }, res)
  assert.equal(res.statusCode, 404)
})

test('rejects non-GET requests', async () => {
  const handler = createTicketHandler({ getTicket: async () => null })
  const res = fakeRes()
  await handler.ticket({ method: 'POST', query: { id: ID } }, res)
  assert.equal(res.statusCode, 405)
})
