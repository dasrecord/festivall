import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePayouts, createArtistCode, createArtistHandlers, publicLineup } from './bash-artists.js'
import { ARTIST_AGREEMENT_VERSION } from './bash-agreements.js'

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
    async sign(code, { signature, signedAt, passOrder, agreementVersion }) {
      const artist = rows.get(code)
      if (!artist) return { status: 'not_found' }
      if (artist.status === 'signed') return { status: 'already_signed', passOrderId: artist.passOrderId }
      Object.assign(artist, { status: 'signed', signature, signedAt, agreementVersion, passOrderId: 'pass-1' })
      return { status: 'signed', passOrderId: 'pass-1', passOrder }
    },
    async setPerformed(code, performed) {
      const artist = rows.get(code)
      if (!artist) return false
      Object.assign(artist, { performed })
      return true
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
  isAdmin: async (req) => req.get('authorization') === 'Bearer admin-uid-token',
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

test('commission is $3 per DJ ticket; base is paid only after performing', () => {
  const artists = [
    { code: 'aaaaa', name: 'A', status: 'signed', performed: true },
    { code: 'bbbbb', name: 'B', status: 'signed', performed: false },
    { code: 'ccccc', name: 'C', status: 'invited', performed: false }
  ]
  const orders = [
    { promoCode: 'aaaaa', baseCad: 15 },
    { promoCode: 'aaaaa', baseCad: 15 },
    { promoCode: 'aaaaa', baseCad: 15 },
    { promoCode: 'bbbbb', baseCad: 20 }
  ]
  const report = computePayouts({ artists, orders })
  assert.equal(report.totalTickets, 4)
  assert.equal(report.totalRevenueCad, 65)
  assert.equal(report.artists.length, 2)
  const a = report.artists.find((row) => row.code === 'aaaaa')
  const b = report.artists.find((row) => row.code === 'bbbbb')
  assert.equal(a.commissionCad, 9)
  assert.equal(a.basePayoutCad, 50)
  assert.equal(a.payoutCad, 59)
  assert.equal(b.commissionCad, 3)
  assert.equal(b.basePayoutCad, 0)
  assert.equal(b.payoutCad, 3)

  const custom = computePayouts({ artists, orders, commissionPerTicketCad: 2.5 })
  assert.equal(custom.artists.find((row) => row.code === 'aaaaa').commissionCad, 7.5)
})

test('no ticket sales pays nothing until the DJ performs', () => {
  const report = computePayouts({
    artists: [{ code: 'aaaaa', name: 'A', status: 'signed', performed: false }],
    orders: []
  })
  assert.equal(report.artists[0].payoutCad, 0)
  const performed = computePayouts({
    artists: [{ code: 'aaaaa', name: 'A', status: 'signed', performed: true }],
    orders: []
  })
  assert.equal(performed.artists[0].payoutCad, 50)
})

test('invite emails the offer only when the admin opts in', async () => {
  const sent = []
  const codes = ['aaaaa', 'bbbbb']
  const handlers = createArtistHandlers(deps(fakeRepo(), {
    isAdmin: async () => true,
    makeCode: () => codes.shift(),
    sendOffer: async (offer) => sent.push(offer),
  }))
  const optedOut = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com', sendOffer: false }), optedOut)
  assert.equal(optedOut.body.emailSent, false)
  assert.equal(sent.length, 0)

  const optedIn = fakeRes()
  await handlers.invite(req({ name: 'DJ2', email: 'dj2@example.com', sendOffer: true }), optedIn)
  assert.equal(optedIn.statusCode, 200)
  assert.equal(optedIn.body.emailSent, true)
  assert.equal(sent[0].email, 'dj2@example.com')
  assert.equal(sent[0].offerUrl, `https://festivall.ca/bash/artist/${optedIn.body.code}`)
})

test('reports no email when the relay is disabled', async () => {
  const handlers = createArtistHandlers(deps(fakeRepo(), {
    isAdmin: async () => true,
    sendOffer: async () => false,
  }))
  const res = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com', sendOffer: true }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.emailSent, false)
})

test('a failed offer email still creates the invite and returns the link', async () => {
  const repo = fakeRepo()
  const errors = []
  const handlers = createArtistHandlers(deps(repo, {
    isAdmin: async () => true,
    sendOffer: async () => { throw new Error('relay down') },
    logError: (error) => errors.push(error.message),
  }))
  const res = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com', sendOffer: true }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.emailSent, false)
  assert.equal(res.body.offerUrl, 'https://festivall.ca/bash/artist/abcde')
  assert.equal(repo.rows.has('abcde'), true)
  assert.deepEqual(errors, ['relay down'])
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

test('signing records the agreement version it was made against', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'invited' } })
  const handlers = createArtistHandlers(deps(repo))
  await handlers.sign(req({ code: 'abcde', email: 'dj@example.com', signature: 'DJ Name', agree: true }), fakeRes())
  assert.equal(repo.rows.get('abcde').agreementVersion, ARTIST_AGREEMENT_VERSION)
})

test('admin check blocks a request without a valid admin session', async () => {
  const handlers = createArtistHandlers(deps(fakeRepo()))
  const res = fakeRes()
  await handlers.payouts({ method: 'GET', get: () => 'Bearer wrong' }, res)
  assert.equal(res.statusCode, 401)
  const invite = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com' }), invite)
  assert.equal(invite.statusCode, 401)
})

test('invite creates a code and an offer URL for an admin', async () => {
  const repo = fakeRepo()
  const handlers = createArtistHandlers(deps(repo))
  const res = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'DJ@Example.com' }, { authorization: 'Bearer admin-uid-token' }), res)
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.offerUrl, 'https://festivall.ca/bash/artist/abcde')
  assert.equal(repo.rows.get('abcde').email, 'dj@example.com')
  assert.equal(repo.rows.get('abcde').performed, false)
})

test('marking a DJ performed is admin-only and reports unknown codes', async () => {
  const repo = fakeRepo({ abcde: { name: 'DJ', email: 'dj@example.com', status: 'signed' } })
  const handlers = createArtistHandlers(deps(repo))
  const denied = fakeRes()
  await handlers.perform(req({ code: 'abcde', performed: true }), denied)
  assert.equal(denied.statusCode, 401)

  const ok = fakeRes()
  await handlers.perform(req({ code: 'abcde', performed: true }, { authorization: 'Bearer admin-uid-token' }), ok)
  assert.equal(ok.statusCode, 200)
  assert.equal(repo.rows.get('abcde').performed, true)

  const missing = fakeRes()
  await handlers.perform(req({ code: 'zzzzz', performed: true }, { authorization: 'Bearer admin-uid-token' }), missing)
  assert.equal(missing.statusCode, 404)
})

test('crew invite stores the role, crew label, and their own base fee', async () => {
  const repo = fakeRepo()
  const handlers = createArtistHandlers(deps(repo, { isAdmin: async () => true }))
  const res = fakeRes()
  await handlers.invite(req({ role: 'crew', crewRole: 'Lighting & Resolume', name: 'Nish', email: 'nish@example.com', basePayoutCad: 150 }), res)
  assert.equal(res.statusCode, 200)
  const saved = repo.rows.get('abcde')
  assert.equal(saved.role, 'crew')
  assert.equal(saved.crewRole, 'Lighting & Resolume')
  assert.equal(saved.basePayoutCad, 150)
})

test('crew invites need a role label and a sensible base fee', async () => {
  const handlers = createArtistHandlers(deps(fakeRepo(), { isAdmin: async () => true }))
  const missingRole = fakeRes()
  await handlers.invite(req({ role: 'crew', name: 'Nandan', email: 'nandan@example.com', basePayoutCad: 100 }), missingRole)
  assert.equal(missingRole.statusCode, 400)
  const tooHigh = fakeRes()
  await handlers.invite(req({ role: 'crew', crewRole: 'Front gate', name: 'Nandan', email: 'nandan@example.com', basePayoutCad: 5000 }), tooHigh)
  assert.equal(tooHigh.statusCode, 400)
})

test('public lineup lists only signed DJs by stage name, sorted', () => {
  const artists = [
    { code: 'aaaaa', name: 'Legal Name B', actName: 'Zed', status: 'signed', role: 'dj' },
    { code: 'bbbbb', name: 'Legal Name A', actName: '', status: 'signed' },
    { code: 'ccccc', name: 'Pending DJ', actName: 'Pending', status: 'invited', role: 'dj' },
    { code: 'ddddd', name: 'Nandan', status: 'signed', role: 'crew' }
  ]
  assert.deepEqual(publicLineup(artists), ['Legal Name A', 'Zed'])
})

test('lineup endpoint is GET-only and never returns private fields', async () => {
  const repo = fakeRepo({
    aaaaa: { name: 'DJ', actName: 'Stage', email: 'dj@example.com', status: 'signed', role: 'dj', payouts: [], signature: 'Sig' }
  })
  const handlers = createArtistHandlers(deps(repo))
  const post = fakeRes()
  await handlers.lineup(req({}), post)
  assert.equal(post.statusCode, 405)
  const res = fakeRes()
  await handlers.lineup({ method: 'GET', get: () => undefined }, res)
  assert.deepEqual(res.body, { artists: ['Stage'] })
})

test('DJ invites default to the standard base fee and role', async () => {
  const repo = fakeRepo()
  const handlers = createArtistHandlers(deps(repo, { isAdmin: async () => true }))
  const res = fakeRes()
  await handlers.invite(req({ name: 'DJ', email: 'dj@example.com' }), res)
  assert.equal(repo.rows.get('abcde').role, 'dj')
  assert.equal(repo.rows.get('abcde').basePayoutCad, 50)
})

test('crew base fee is paid per person once marked done', () => {
  const report = computePayouts({
    artists: [
      { code: 'crew1', role: 'crew', crewRole: 'Front gate', basePayoutCad: 120, performed: true, status: 'signed' },
      { code: 'crew2', role: 'crew', crewRole: 'Lighting', basePayoutCad: 200, performed: false, status: 'signed' },
    ],
    orders: [],
  })
  assert.equal(report.artists[0].basePayoutCad, 120)
  assert.equal(report.artists[0].payoutCad, 120)
  assert.equal(report.artists[1].payoutCad, 0)
})
