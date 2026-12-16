import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASH_PRICE_LADDER } from './bash-pricing.js'
import { INVESTOR_AGREEMENT_VERSION } from './bash-agreements.js'
import {
  breakdownFromBudget,
  computeOfferScenarios,
  createInvestorHandlers,
  ticketRevenueAtCapacity,
  validateInKind,
  validateOffer,
} from './bash-investors.js'

const deal = { profitSharePct: 50, ticketRevenueAtCapacityCad: 7000, otherRevenueCad: 0, committedCad: 1000 }
const ID = 'abcdefghijklmnopqrst'

function fakeRes() {
  return {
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
  }
}

function fakeRepo(seed = []) {
  const rows = new Map(seed.map((row) => [row.token, { ...row }]))
  return {
    rows,
    async list() {
      return [...rows.values()]
    },
    async get(token) {
      return rows.get(token) ?? null
    },
    async create(token, data) {
      rows.set(token, { token, ...data })
    },
    async setStatus(token, status, extra = {}) {
      const row = rows.get(token)
      if (!row) return false
      Object.assign(row, extra, { status })
      return true
    },
    async remove(token) {
      return rows.delete(token)
    },
  }
}

function handlers({ repo = fakeRepo(), admin = true, sent = [] } = {}) {
  return createInvestorHandlers({
    repo,
    loadBudget: async () => ({
      revenue: { otherCad: 0 },
      totals: { committedCad: 1000 },
    }),
    ladder: BASH_PRICE_LADDER,
    capacity: 300,
    isAdmin: async () => admin,
    sendOffer: async (offer) => {
      sent.push(offer)
      return true
    },
    siteUrl: 'https://festivall.ca',
    logError: () => {},
  })
}

test('ticket revenue at capacity fills the ladder cumulatively', () => {
  // 100 early-bird tickets at $20 plus 200 regular at $25.
  assert.equal(ticketRevenueAtCapacity(BASH_PRICE_LADDER, 300), 7000)
  assert.equal(ticketRevenueAtCapacity(BASH_PRICE_LADDER, 50), 1000)
})

test('2-way split gives the base amount; 3-way gives the adjusted stake and same total capital', () => {
  const { totalCapitalCad, scenarios } = computeOfferScenarios({ deal, amountCad: 100 })
  assert.equal(totalCapitalCad, 200)

  const quarter = scenarios[0]
  assert.equal(quarter.salesPct, 25)
  assert.equal(quarter.grossProfitCad, 750)
  assert.equal(quarter.poolCad, 375)
  assert.equal(quarter.splits[0].stakeCad, 100)
  assert.equal(quarter.splits[0].payoutCad, 287.5)
  assert.equal(quarter.splits[1].stakeCad, 66.67)
  assert.equal(quarter.splits[1].payoutCad, 191.67)
  assert.equal(quarter.splits[2].payoutCad, 143.75)
})

test('100% sales reaches the full pool', () => {
  const full = computeOfferScenarios({ deal, amountCad: 100 }).scenarios[2]
  assert.equal(full.grossProfitCad, 6000)
  assert.equal(full.poolCad, 3000)
  assert.equal(full.splits[0].payoutCad, 1600)
  assert.equal(full.splits[0].profitCad, 1500)
})

test('in-kind value counts toward the stake and reduces cash due', () => {
  const { scenarios } = computeOfferScenarios({ deal, amountCad: 300, inKindCad: 300 })
  const twoWay = scenarios[1].splits[0]
  assert.equal(twoWay.stakeCad, 300)
  assert.equal(twoWay.inKindCad, 300)
  assert.equal(twoWay.cashDueCad, 0)

  const threeWay = scenarios[1].splits[1]
  assert.equal(threeWay.stakeCad, 200)
  assert.equal(threeWay.inKindCad, 200)
  assert.equal(threeWay.cashDueCad, 0)
})

test('no profit pays no profit share, but the stake is still returned', () => {
  const loss = { ...deal, committedCad: 9000 }
  const quarter = computeOfferScenarios({ deal: loss, amountCad: 100 }).scenarios[0]
  assert.equal(quarter.grossProfitCad, -7250)
  assert.equal(quarter.poolCad, 0)
  assert.equal(quarter.splits[0].payoutCad, 100)
  assert.equal(quarter.splits[0].profitCad, 0)
})

test('validateOffer accepts a blank email and rejects bad input', () => {
  assert.equal(validateOffer({ name: 'Nish', amountCad: 500 }).value.email, '')
  assert.equal(validateOffer({ name: '', amountCad: 500 }).error, 'A name is required.')
  assert.match(validateOffer({ name: 'Chris', email: 'nope', amountCad: 500 }).error, /valid email/)
  assert.match(validateOffer({ name: 'Chris', amountCad: 0 }).error, /between/)
  assert.match(validateOffer({ name: 'Brandon', amountCad: 300, inKindCad: 700 }).error, /In-kind/)
  assert.equal(validateOffer({ name: 'Nish', amountCad: 500 }).value.showBreakdown, false)
  assert.equal(validateOffer({ name: 'Nish', amountCad: 500, showBreakdown: true }).value.showBreakdown, true)
})

test('breakdown exposes group totals only, not individual fees', () => {
  const budget = {
    revenue: { ticketsCad: 6000, otherCad: 500, totalCad: 6500 },
    djs: { committedCad: 2000, lines: [{ name: 'DJ Secret', totalCad: 2000 }] },
    crew: { committedCad: 800, lines: [{ name: 'Sam', totalCad: 800 }] },
    categories: { food: { committedCad: 300 }, marketing: { committedCad: 0 } },
    totals: { committedCad: 3100, netCad: 3400 },
  }
  const breakdown = breakdownFromBudget(budget)
  assert.equal(breakdown.djsCad, 2000)
  assert.equal(breakdown.crewCad, 800)
  assert.deepEqual(breakdown.expenses, [{ category: 'food', committedCad: 300 }, { category: 'marketing', committedCad: 0 }])
  assert.equal(breakdown.committedCad, 3100)
  assert.equal(JSON.stringify(breakdown).includes('DJ Secret'), false)
})

test('report requires admin and lists offers with scenarios and offer URLs', async () => {
  const repo = fakeRepo([{ token: ID, name: 'Brandon', email: 'b@example.com', amountCad: 300, inKindCad: 300, status: 'pending' }])
  const denied = fakeRes()
  await handlers({ repo, admin: false }).report({ method: 'GET' }, denied)
  assert.equal(denied.statusCode, 401)

  const res = fakeRes()
  await handlers({ repo }).report({ method: 'GET' }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.offers[0].offerUrl, `https://festivall.ca/bash/investor/${ID}`)
  assert.equal(res.body.offers[0].scenarios.length, 3)
})

test('create stores the offer and emails it only when an email is given and requested', async () => {
  const repo = fakeRepo()
  const sent = []
  const h = handlers({ repo, sent })

  const res = fakeRes()
  await h.update({ method: 'POST', body: { action: 'create', name: 'Nish', email: 'nish@example.com', amountCad: 500, sendOffer: true } }, res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.emailSent, true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].email, 'nish@example.com')

  const linkOnly = fakeRes()
  await h.update({ method: 'POST', body: { action: 'create', name: 'Owner rig', amountCad: 300, inKindCad: 300, sendOffer: true } }, linkOnly)
  assert.equal(linkOnly.statusCode, 200)
  assert.equal(linkOnly.body.emailSent, false)
  assert.equal(sent.length, 1)
  assert.equal(repo.rows.size, 2)
})

test('view and respond only work with the matching email', async () => {
  const repo = fakeRepo([{ token: ID, name: 'Chris', email: 'chris@example.com', amountCad: 300, inKindCad: 0, status: 'pending' }])
  const h = handlers({ repo })

  const wrong = fakeRes()
  await h.view({ method: 'POST', body: { token: ID, email: 'other@example.com' } }, wrong)
  assert.equal(wrong.statusCode, 404)

  const view = fakeRes()
  await h.view({ method: 'POST', body: { token: ID, email: 'Chris@example.com' } }, view)
  assert.equal(view.statusCode, 200)
  assert.equal(view.body.scenarios.length, 3)
  assert.equal(view.body.name, 'Chris')

  const accept = fakeRes()
  await h.respond({ method: 'POST', body: { token: ID, email: 'chris@example.com', response: 'accepted', cashRemainderConfirmed: true, agreementAccepted: true, inKindItems: [{ type: 'lights', valueCad: 100 }] } }, accept)
  assert.equal(accept.statusCode, 200)
  assert.equal(repo.rows.get(ID).status, 'accepted')
  assert.equal(repo.rows.get(ID).inKindCad, 100)
  assert.equal(repo.rows.get(ID).agreementVersion, INVESTOR_AGREEMENT_VERSION)
  assert.deepEqual(repo.rows.get(ID).inKindItems, [{ type: 'lights', description: '', valueCad: 100 }])

  const unsigned = fakeRes()
  await h.respond({ method: 'POST', body: { token: ID, email: 'chris@example.com', response: 'accepted', cashRemainderConfirmed: true, agreementAccepted: false } }, unsigned)
  assert.equal(unsigned.statusCode, 400)

  const bad = fakeRes()
  await h.respond({ method: 'POST', body: { token: ID, email: 'chris@example.com', response: 'maybe' } }, bad)
  assert.equal(bad.statusCode, 400)
})

test('validateInKind requires cash confirmation and caps in-kind at the stake', () => {
  assert.match(validateInKind([], 300, false).error, /Confirm/)
  assert.match(validateInKind(undefined, 300).error, /Confirm/)
  assert.deepEqual(validateInKind([], 300, true).value, { inKindItems: [], inKindCad: 0 })
  const ok = validateInKind([{ type: 'speaker_rig', valueCad: 200 }, { type: 'other', description: ' Cables ', valueCad: 50 }], 300, true)
  assert.deepEqual(ok.value, {
    inKindItems: [{ type: 'speaker_rig', description: '', valueCad: 200 }, { type: 'other', description: 'Cables', valueCad: 50 }],
    inKindCad: 250,
  })
  assert.match(validateInKind([{ type: 'speaker_rig', valueCad: 400 }], 300, true).error, /more than your stake/)
  assert.match(validateInKind([{ type: 'drums', valueCad: 100 }], 300, true).error, /type/)
  assert.match(validateInKind([{ type: 'lights', valueCad: 0 }], 300, true).error, /above zero/)
  assert.match(validateInKind([{ type: 'other', valueCad: 50 }], 300, true).error, /Describe/)
})

test('setStatus, remove and unknown actions', async () => {
  const repo = fakeRepo([{ token: ID, name: 'Owner rig', amountCad: 300, inKindCad: 300, status: 'pending' }])
  const h = handlers({ repo })

  const status = fakeRes()
  await h.update({ method: 'POST', body: { action: 'setStatus', token: ID, status: 'accepted' } }, status)
  assert.equal(status.statusCode, 200)
  assert.equal(repo.rows.get(ID).status, 'accepted')

  const removed = fakeRes()
  await h.update({ method: 'POST', body: { action: 'remove', token: ID } }, removed)
  assert.equal(removed.statusCode, 200)

  const missing = fakeRes()
  await h.update({ method: 'POST', body: { action: 'remove', token: ID } }, missing)
  assert.equal(missing.statusCode, 404)

  const unknown = fakeRes()
  await h.update({ method: 'POST', body: { action: 'nope' } }, unknown)
  assert.equal(unknown.statusCode, 400)
})
