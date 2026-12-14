import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBashStore } from './bash-store.js'
import { createDoorHandlers } from './bash-door.js'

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
const adminReq = (method, id) => ({
  method,
  query: { id },
  body: { id },
  get: (name) => (name === 'authorization' ? 'Bearer ok' : ''),
})

// Minimal Firestore stand-in: one orders doc, transactions that read then write.
function fakeDb(initial) {
  const docs = { [ID]: { ...initial } }
  const ref = (id) => ({
    id,
    async get() {
      return { exists: Boolean(docs[id]), data: () => ({ ...docs[id] }), get: (k) => docs[id]?.[k] }
    },
    async update(patch) {
      docs[id] = { ...docs[id], ...patch }
    },
  })
  return {
    docs,
    collection: () => ({ doc: (id) => ref(id) }),
    runTransaction: async (fn) =>
      fn({
        get: async (r) => r.get(),
        update: (r, patch) => {
          docs[r.id] = { ...docs[r.id], ...patch }
        },
      }),
  }
}

const orderStore = (order) => {
  const db = fakeDb(order)
  return createBashStore({ getDb: () => db })
}

test('check-in succeeds once, then reports already_in', async () => {
  const store = orderStore({ status: 'paid', tierLabel: 'Regular', drinkCount: 2, drinksRedeemed: 0 })
  assert.equal((await store.checkIn(ID)).status, 'checked_in')
  assert.equal((await store.checkIn(ID)).status, 'already_in')
})

test('check-in refuses orders that are not paid', async () => {
  const store = orderStore({ status: 'pending', tierLabel: 'Regular' })
  assert.equal((await store.checkIn(ID)).status, 'not_paid')
})

test('drinks cannot be redeemed before check-in', async () => {
  const store = orderStore({ status: 'paid', tierLabel: 'Regular', drinkCount: 2, drinksRedeemed: 0 })
  assert.equal((await store.redeemDrink(ID)).status, 'not_checked_in')
})

test('drinks stop at the purchased count', async () => {
  const store = orderStore({
    status: 'paid',
    tierLabel: 'Regular',
    drinkCount: 2,
    drinksRedeemed: 0,
    checkedInAt: new Date(),
  })
  const first = await store.redeemDrink(ID)
  const second = await store.redeemDrink(ID)
  const third = await store.redeemDrink(ID)
  assert.equal(first.status, 'redeemed')
  assert.equal(first.drinksLeft, 1)
  assert.equal(second.drinksLeft, 0)
  assert.equal(third.status, 'no_drinks_left')
})

test('handlers reject non-admin requests before touching the store', async () => {
  let touched = false
  const store = { checkIn: async () => (touched = true) }
  const handlers = createDoorHandlers({ store, isAdmin: async () => false })
  const res = fakeRes()
  await handlers.checkIn(adminReq('POST', ID), res)
  assert.equal(res.statusCode, 401)
  assert.equal(touched, false)
})

test('handlers reject malformed ticket IDs', async () => {
  const handlers = createDoorHandlers({ store: {}, isAdmin: async () => true })
  const res = fakeRes()
  await handlers.redeemDrink(adminReq('POST', 'nope'), res)
  assert.equal(res.statusCode, 400)
})

test('handlers pass through store results for admins', async () => {
  const store = { redeemDrink: async (id) => ({ status: 'redeemed', id, drinksLeft: 1 }) }
  const handlers = createDoorHandlers({ store, isAdmin: async () => true })
  const res = fakeRes()
  await handlers.redeemDrink(adminReq('POST', ID), res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, { status: 'redeemed', id: ID, drinksLeft: 1 })
})
