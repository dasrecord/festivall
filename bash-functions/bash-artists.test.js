import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePayouts, createArtistCode, createArtistHandlers, tokenMatches } from './bash-artists.js'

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
    }
  }
}

function fakeRepo(initial = {}) {
  const rows = new Map(Object.entries(initial))
  return {
    rows,
    async createIfAbsent(code, data) {
      if (rows.has(code)) return false
      rows.set(code, data)
      return true
    },
    async get(code) {
      return rows.get(code) ?? null
    },
    async sign(code, { signature, signedAt, passOrder }) {
      const artist = rows.get(code)
      if (!artist) return { status: 'not_found' }
      if (artist.status === 'signed') return { status: 'already_signed', passOrderId: artist.passOrderId }
      Object.assign(artist, { status: 'signed', signature, signedAt, passOrderId: 'pass-1' })
      return { status: 'signed', passOrderId: 'pass-1', passOrder }
    },
    async listArtists() {
      return [...rows.entries()].map(([code, data]) => ({ code, ...data }))
    },
    async listPaidTicketOrders() {
      return []
    }
  }
}

const deps = (repo, overrides = {}) => ({
  repo,
  makeCode: () => 'abcde',
  reunionCodeTaken: async () => false,
  siteUrl: 'https://festivall.ca',
  isAdmin: (req) => req.get('x-admin-token') === 'secret',
  now: () => new Date('2027-01-15T12:00:00Z'),
  logError: () => {},
  ...overrides
})

const req = (body, headers = {}) => ({ method: 'POST', body, get: (name) => headers[name] })

test('artist codes are 5 characters without look-alike letters', () => {
  for (let i = 0; i < 200; i += 1) {
    assert.match(createArtistCode(), /^[abcdefghjkmnpqrstuvwxyz23456789]{5}$/)
  }
})

test('payout is base fee plus a ticket-share of the 10% pool', () => {
  const artists = [
    { code: 'aaaaa', name: 'A', status: 'signed' },
    { code: 'bbbbb', name: 'B', status: 'signed' },
    { code: 'ccccc', name: 'C', status: 'invited' }
  ]
  const orders = [
    { promoCode: 'aaaaa', baseCad: 10 },
    { promoCode: 'aaaaa', baseCad: 10 },
    { promoCode: 'aaaaa', baseCad: 10 },
    { promoCode: 'bbbbb', baseCad: 12.5 }
  ]
  const report = computePayouts({ artists, orders })
  assert.equal(report.totalTickets, 4)
  assert.equal(report.totalRevenueCad, 42.5)
  assert.equal(report.poolCad, 4.25)
  const a = report.artists.find((row) => row.code === 'aaaaa')
  const b = report.artists.find((row) => row.code === 'bbbbb')
  assert.equal(report.artists.length, 2)
  assert.equal(a.poolShareCad, 3.19)
  assert.equal(a.payoutCad, 53.19)
  assert.equal(b.poolShareCad, 1.06)
  assert.equal(b.payoutCad, 51.06)
})

test('no ticket sales still pays the base fee and no pool', () => {
  const report = computePayouts({ artists: [{ code: 'aaaaa', name: 'A', status: 'signed' }], orders: [] })
  assert.equal(report.poolCad, 0)
  assert.equal(report.artists[0].payoutCad, 50)
})

test('offer reveals nothing when the email does not match the invite', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'invited' } })
  const handlers = createArtistHandlers(deps(repo))
  const res = fakeRes()
  await handlers.offer(req({ code: 'abcde', email: 'someone@example.com' }), res)
  assert.equal(res.statusCode, 404)
  assert.equal(res.body.name, undefined)
})

test('offer returns the terms and no promo link until signed', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'invited' } })
  const handlers = createArtistHandlers(deps(repo))
  const res = fakeRes()
  await handlers.offer(req({ code: 'ABCDE', email: 'DJ@example.com' }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.basePayoutCad, 50)
  assert.equal(res.body.promoUrl, null)
})

test('signing requires agreement and a typed name', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'invited' } })
  const handlers = createArtistHandlers(deps(repo))
  const res = fakeRes()
  await handlers.sign(req({ code: 'abcde', email: 'dj@example.com', signature: 'DJ Name', agree: false }), res)
  assert.equal(res.statusCode, 400)
  await handlers.sign(req({ code: 'abcde', email: 'dj@example.com', signature: 'D', agree: true }), res)
  assert.equal(res.statusCode, 400)
})

test('signing issues the promo link and is idempotent', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'invited' } })
  const handlers = createArtistHandlers(deps(repo))
  const first = fakeRes()
  await handlers.sign(req({ code: 'abcde', email: 'dj@example.com', signature: 'DJ Name', agree: true }), first)
  assert.equal(first.statusCode, 200)
  assert.equal(first.body.promoUrl, 'https://festivall.ca/bash/tickets?code=abcde')

  const second = fakeRes()
  await handlers.sign(req({ code: 'abcde', email: 'dj@example.com', signature: 'DJ Name', agree: true }), second)
  assert.equal(second.statusCode, 200)
  assert.equal(second.body.passOrderId, 'pass-1')
})

test('admin endpoints reject requests without the token', async () => {
  const handlers = createArtistHandlers(deps(fakeRepo()))
  const res = fakeRes()
  await handlers.payouts({ method: 'GET', get: () => 'wrong' }, res)
  assert.equal(res.statusCode, 401)
  const invite = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com' }), invite)
  assert.equal(invite.statusCode, 401)
})

test('invite creates a code and an offer URL for an admin', async () => {
  const repo = fakeRepo()
  const handlers = createArtistHandlers(deps(repo))
  const res = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'DJ@Example.com' }, { 'x-admin-token': 'secret' }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.offerUrl, 'https://festivall.ca/bash/artist/abcde')
  assert.equal(repo.rows.get('abcde').email, 'dj@example.com')
})

test('token comparison rejects mismatched and missing tokens', () => {
  assert.equal(tokenMatches('secret', 'secret'), true)
  assert.equal(tokenMatches('secret', 'secrex'), false)
  assert.equal(tokenMatches(undefined, 'secret'), false)
  assert.equal(tokenMatches('secret', ''), false)
})
