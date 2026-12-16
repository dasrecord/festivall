import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeBudget, createBudgetHandlers, validateItem } from './bash-budget.js'

const ID = 'abcdefghijklmnopqrst'

function fakeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

const artists = [
  { code: 'dj001', status: 'signed', role: 'dj', name: 'Dana', actName: 'DJ Dana', performed: true, paidOut: true },
  { code: 'dj002', status: 'signed', role: 'dj', name: 'Sam', performed: false },
  { code: 'cr001', status: 'signed', role: 'crew', crewRole: 'Front gate', name: 'Riley', basePayoutCad: 120 },
  { code: 'inv01', status: 'invited', role: 'dj', name: 'Not signed' },
]

const orders = [
  { promoKind: 'artist', promoCode: 'dj001', baseCad: 20 },
  { promoKind: 'artist', promoCode: 'dj001', baseCad: 25 },
  { promoKind: 'reunion', promoCode: 'XYZ', baseCad: 25 },
]

test('computeBudget totals committed, paid and net across DJs, crew, manual items and revenue', () => {
  const items = [
    { id: '1', kind: 'expense', category: 'food', label: 'Pizza', amount: 200, paid: true },
    { id: '2', kind: 'expense', category: 'infrastructure', label: 'Sound rental', amount: 400, paid: false },
    { id: '3', kind: 'revenue', category: 'other', label: 'Door cash', amount: 300, paid: false },
  ]
  const budget = computeBudget({ artists, orders, items, commissionPerTicketCad: 3 })

  assert.equal(budget.revenue.ticketsCad, 70)
  assert.equal(budget.revenue.ticketCount, 3)
  assert.equal(budget.revenue.otherCad, 300)
  assert.equal(budget.revenue.totalCad, 370)

  // dj001: 50 base + 6 commission (2 tickets). dj002: 50 base. cr001: 120 base.
  assert.equal(budget.djs.lines.length, 2)
  assert.equal(budget.djs.committedCad, 106)
  assert.equal(budget.djs.paidCad, 56)
  assert.equal(budget.crew.committedCad, 120)
  assert.equal(budget.crew.paidCad, 0)

  assert.equal(budget.categories.food.paidCad, 200)
  assert.equal(budget.categories.infrastructure.committedCad, 400)

  assert.equal(budget.totals.committedCad, 826)
  assert.equal(budget.totals.paidCad, 256)
  assert.equal(budget.totals.outstandingCad, 570)
  assert.equal(budget.totals.netCad, -456)
})

test('computeBudget ignores uninvited artists and non-artist promo orders for commission', () => {
  const budget = computeBudget({ artists, orders, items: [], commissionPerTicketCad: 3 })
  assert.equal(budget.djs.lines.find((line) => line.code === 'dj001').tickets, 2)
  assert.equal(budget.djs.lines.some((line) => line.code === 'inv01'), false)
})

test('validateItem accepts a valid expense and rejects bad input', () => {
  const ok = validateItem({ kind: 'expense', category: 'marketing', label: '  Posters ', amount: '75.456' })
  assert.deepEqual(ok.value, { kind: 'expense', category: 'marketing', label: 'Posters', amount: 75.46, paid: false })

  assert.ok(validateItem({ kind: 'expense', category: 'crew', label: 'x', amount: 10 }).error)
  assert.ok(validateItem({ kind: 'bogus', label: 'x', amount: 10 }).error)
  assert.ok(validateItem({ kind: 'expense', category: 'food', label: '', amount: 10 }).error)
  assert.ok(validateItem({ kind: 'expense', category: 'food', label: 'x', amount: 0 }).error)
  assert.ok(validateItem({ kind: 'revenue', label: 'x', amount: 1e9 }).error)
})

test('validateItem stores revenue under the other category', () => {
  const result = validateItem({ kind: 'revenue', label: 'Bar sponsor', amount: 500 })
  assert.equal(result.value.category, 'other')
})

function fakeRepos() {
  const items = new Map()
  const artistRows = new Map(artists.map((a) => [a.code, { ...a }]))
  return {
    items,
    artistRows,
    artistRepo: {
      async listArtists() {
        return [...artistRows.entries()].map(([code, data]) => ({ code, ...data }))
      },
      async setPaidOut(code, paid) {
        if (!artistRows.has(code)) return false
        artistRows.set(code, { ...artistRows.get(code), paidOut: paid })
        return true
      },
    },
    budgetRepo: {
      async listPaidOrders() {
        return orders
      },
      async listItems() {
        return [...items.entries()].map(([id, data]) => ({ id, ...data }))
      },
      async addItem(data) {
        items.set(ID, data)
        return ID
      },
      async removeItem(id) {
        return items.delete(id)
      },
      async setItemPaid(id, paid) {
        if (!items.has(id)) return false
        items.set(id, { ...items.get(id), paid })
        return true
      },
    },
  }
}

function handlers(repos, { admin = true } = {}) {
  return createBudgetHandlers({
    ...repos,
    isAdmin: async () => admin,
    commissionPerTicketCad: 3,
    logError: () => {},
  })
}

test('report requires GET and an admin', async () => {
  const repos = fakeRepos()
  const res = fakeRes()
  await handlers(repos).report({ method: 'POST' }, res)
  assert.equal(res.statusCode, 405)

  const denied = fakeRes()
  await handlers(repos, { admin: false }).report({ method: 'GET' }, denied)
  assert.equal(denied.statusCode, 401)

  const ok = fakeRes()
  await handlers(repos).report({ method: 'GET' }, ok)
  assert.equal(ok.statusCode, 200)
  assert.equal(ok.body.revenue.ticketCount, 3)
})

test('update adds, marks paid, removes items and marks DJ payouts', async () => {
  const repos = fakeRepos()
  const h = handlers(repos)

  const added = fakeRes()
  await h.update({ method: 'POST', body: { action: 'addItem', kind: 'expense', category: 'food', label: 'Tacos', amount: 90 } }, added)
  assert.equal(added.statusCode, 200)
  assert.equal(added.body.id, ID)

  const paid = fakeRes()
  await h.update({ method: 'POST', body: { action: 'setItemPaid', id: ID, paid: true } }, paid)
  assert.equal(paid.statusCode, 200)
  assert.equal(repos.items.get(ID).paid, true)

  const payout = fakeRes()
  await h.update({ method: 'POST', body: { action: 'setPayoutPaid', code: 'DJ002', paid: true } }, payout)
  assert.equal(payout.statusCode, 200)
  assert.equal(repos.artistRows.get('dj002').paidOut, true)

  const badCode = fakeRes()
  await h.update({ method: 'POST', body: { action: 'setPayoutPaid', code: 'not-a-code', paid: true } }, badCode)
  assert.equal(badCode.statusCode, 400)

  const removed = fakeRes()
  await h.update({ method: 'POST', body: { action: 'removeItem', id: ID } }, removed)
  assert.equal(removed.statusCode, 200)
  assert.equal(repos.items.size, 0)

  const missing = fakeRes()
  await h.update({ method: 'POST', body: { action: 'removeItem', id: ID } }, missing)
  assert.equal(missing.statusCode, 404)
})

test('update rejects unknown actions and non-admins', async () => {
  const repos = fakeRepos()
  const unknown = fakeRes()
  await handlers(repos).update({ method: 'POST', body: { action: 'drop' } }, unknown)
  assert.equal(unknown.statusCode, 400)

  const denied = fakeRes()
  await handlers(repos, { admin: false }).update({ method: 'POST', body: { action: 'addItem' } }, denied)
  assert.equal(denied.statusCode, 401)
})

test('computeBudget splits drink revenue from tickets and commits drink cost', () => {
  const drinkOrders = [{ baseCad: 35, drinkCount: 2 }, { baseCad: 25, drinkCount: 0 }]
  const budget = computeBudget({ artists: [], orders: drinkOrders, items: [], commissionPerTicketCad: 3 })
  assert.equal(budget.revenue.drinksCad, 10)
  assert.equal(budget.revenue.ticketsCad, 50)
  assert.equal(budget.revenue.totalCad, 60)
  assert.equal(budget.drinks.costCad, 6)
  assert.equal(budget.drinks.marginCad, 4)
  assert.equal(budget.totals.committedCad, 6)
})
