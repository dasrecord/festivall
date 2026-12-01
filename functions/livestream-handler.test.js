import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLivestreamHandler } from './livestream-handler.js'
import { validateArtist, validateStream } from './livestream-validation.js'
import { createLivestreamStore } from './livestream-store.js'

const id = '12345678-1234-4234-8234-123456789abc'
const artist = {
  artistName: 'DJ Example',
  instagram: ' @example ',
  idCode: ' Ab123 ',
  shoutouts: 'First shout-out\r\n\r\n Second shout-out ',
  logoUrl: 'https://example.com/logo.png',
  headshotUrl: '',
  additionalAssets: ''
}

function harness(overrides = {}) {
  const records = new Map()
  const artists = new Map()
  const logs = []
  const store = {
    findStream: async (key) => records.get(key),
    listStreams: async () => [...records.values()],
    createStream: async (data, uid) => {
      const stream = { ...data, id, open: true, createdBy: uid }
      records.set(id, stream)
      return stream
    },
    setOpen: async (key, open) => {
      if (!records.has(key)) return false
      records.get(key).open = open
      return true
    },
    submitArtist: async (key, submissionId, data) => {
      if (!records.get(key)?.open) return false
      artists.set(submissionId, data)
      return true
    },
    listArtists: async () => [...artists.values()],
    ...overrides
  }
  const handler = createLivestreamHandler({
    store,
    isAdmin: (uid) => uid === 'admin',
    verifyToken: async (token) => {
      if (token === 'expired')
        throw Object.assign(new Error('Expired'), { code: 'auth/id-token-expired' })
      return { uid: token }
    },
    logError: (error) => logs.push(error)
  })
  async function request(path, method = 'GET', body, token) {
    const response = {
      headers: {},
      code: 200,
      set(name, value) {
        this.headers[name] = value
        return this
      },
      status(code) {
        this.code = code
        return this
      },
      json(data) {
        this.body = data
        return this
      }
    }
    await handler(
      { path, method, body, get: () => (token ? `Bearer ${token}` : undefined) },
      response
    )
    return response
  }
  return { request, records, artists, logs }
}

test('admin creates an intake, artist submits, admin reviews and closes it', async () => {
  const { request } = harness()
  const created = await request(
    '/api/livestream-admin',
    'POST',
    { title: 'Friday', date: '2026-11-27' },
    'admin'
  )
  assert.equal(created.code, 201)
  const publicResult = await request(`/api/livestream-intake/${id}`)
  assert.deepEqual(Object.keys(publicResult.body.stream).sort(), ['date', 'id', 'open', 'title'])
  assert.equal(publicResult.headers['Cache-Control'], 'no-store')
  const saved = await request(`/api/livestream-intake/${id}`, 'POST', {
    ...artist,
    submissionId: id
  })
  assert.equal(saved.code, 201)
  const listed = await request(`/api/livestream-admin/${id}`, 'GET', undefined, 'admin')
  assert.equal(listed.body.artists[0].instagram, '@example')
  assert.equal(listed.body.artists[0].idCode, 'ab123')
  assert.deepEqual(listed.body.artists[0].shoutouts, ['First shout-out', 'Second shout-out'])
  assert.equal(
    (await request(`/api/livestream-admin/${id}`, 'PATCH', { open: false }, 'admin')).code,
    200
  )
  assert.equal(
    (await request(`/api/livestream-intake/${id}`, 'POST', { ...artist, submissionId: id })).code,
    410
  )
  assert.equal(
    (await request(`/api/livestream-admin/${id}`, 'PATCH', { open: true }, 'admin')).code,
    200
  )
})

test('public visitors cannot list intakes or read artist submissions', async () => {
  const { request } = harness()
  for (const path of ['/api/livestream-admin', `/api/livestream-admin/${id}`]) {
    assert.equal((await request(path)).code, 401)
    assert.equal((await request(path, 'GET', undefined, 'visitor')).code, 403)
    assert.equal((await request(path, 'GET', undefined, 'expired')).code, 401)
  }
  assert.equal((await request(`/api/livestream-intake/${id}`)).code, 404)
  assert.equal((await request(`/api/livestream-intake/${id}/artists`)).code, 404)
})

test('two-artist formats validate and persist both profiles with shared shout-outs', async () => {
  const { request, records } = harness()
  records.set(id, { open: true })
  const secondArtist = {
    artistName: ' DJ Second ',
    instagram: 'second.dj',
    idCode: ' CD456 ',
    logoUrl: 'https://example.com/second-logo.png',
    headshotUrl: 'https://example.com/second-headshot.jpg',
    additionalAssets: 'https://example.com/second-press'
  }
  for (const setFormat of ['b2b', 'tag-team', 'together']) {
    const saved = await request(`/api/livestream-intake/${id}`, 'POST', {
      ...artist,
      submissionId: id,
      setFormat,
      secondArtist
    })
    assert.equal(saved.code, 201)
    const listed = await request(`/api/livestream-admin/${id}`, 'GET', undefined, 'admin')
    const entry = listed.body.artists[0]
    assert.equal(entry.setFormat, setFormat)
    assert.deepEqual(entry.secondArtist, {
      artistName: 'DJ Second',
      instagram: '@second.dj',
      idCode: 'cd456',
      logoUrl: secondArtist.logoUrl,
      headshotUrl: secondArtist.headshotUrl,
      additionalAssets: ['https://example.com/second-press']
    })
    assert.deepEqual(entry.shoutouts, ['First shout-out', 'Second shout-out'])
    assert.equal(entry.secondArtist.shoutouts, undefined)
  }
})

test('invalid second-artist data is rejected rather than stored as a solo submission', async () => {
  const validPair = { ...artist, setFormat: 'b2b', secondArtist: { ...artist } }
  const invalid = [
    { setFormat: 'duo' },
    { setFormat: null },
    { secondArtist: null },
    { secondArtist: [] },
    { secondArtist: {} },
    { secondArtist: { ...artist, artistName: ' ' } },
    { secondArtist: { ...artist, instagram: 'https://instagram.com/second' } },
    { secondArtist: { ...artist, idCode: 'bad code' } },
    { secondArtist: { ...artist, logoUrl: 'javascript:alert(1)' } },
    { secondArtist: { ...artist, headshotUrl: 'https://user:password@example.com' } },
    {
      secondArtist: {
        ...artist,
        additionalAssets: Array(11).fill('https://example.com').join('\n')
      }
    }
  ]
  const { request, records, artists: stored } = harness()
  records.set(id, { open: true })
  for (const override of invalid) {
    const response = await request(`/api/livestream-intake/${id}`, 'POST', {
      ...validPair,
      ...override,
      submissionId: id
    })
    assert.equal(response.code, 400)
    assert.ok(response.body.error)
  }
  assert.equal(stored.size, 0)
  assert.throws(() => validateArtist({ ...artist, secondArtist: artist }), /Choose B2B/)
  const solo = validateArtist(artist)
  assert.equal(Object.hasOwn(solo, 'secondArtist'), false)
  assert.equal(Object.hasOwn(solo, 'setFormat'), false)
})

test('invalid bodies and methods return explicit errors', async () => {
  const { request, records } = harness()
  records.set(id, { open: true })
  assert.equal((await request(`/api/livestream-intake/${id}`, 'DELETE')).code, 405)
  assert.equal((await request(`/api/livestream-intake/${id}`, 'POST', artist)).code, 400)
  assert.equal(
    (
      await request(`/api/livestream-intake/${id}`, 'POST', {
        ...artist,
        instagram: 'https://instagram.com/a',
        submissionId: id
      })
    ).code,
    400
  )
  assert.equal(
    (await request(`/api/livestream-admin/${id}`, 'PATCH', { open: 'true' }, 'admin')).code,
    400
  )
  assert.equal((await request('/api/livestream-admin', 'POST', {}, 'admin')).code, 400)
})

test('storage failures are logged and never reported as success', async () => {
  const { request, logs } = harness({
    findStream: async () => {
      throw new Error('Database unavailable')
    }
  })
  const response = await request(`/api/livestream-intake/${id}`)
  assert.equal(response.code, 500)
  assert.equal(logs.length, 1)
})

test('validation enforces exact limits, supported URLs, and calendar dates', () => {
  assert.equal(validateArtist({ ...artist, shoutouts: 'a'.repeat(300) }).shoutouts[0].length, 300)
  assert.throws(() => validateArtist({ ...artist, shoutouts: 'a'.repeat(301) }), /300 characters/)
  assert.equal(
    validateArtist({ ...artist, shoutouts: Array(20).fill('Hi').join('\n') }).shoutouts.length,
    20
  )
  assert.throws(
    () => validateArtist({ ...artist, shoutouts: Array(21).fill('Hi').join('\n') }),
    /20 shout-outs/
  )
  assert.throws(
    () => validateArtist({ ...artist, logoUrl: 'javascript:alert(1)' }),
    /HTTP or HTTPS/
  )
  assert.throws(
    () => validateArtist({ ...artist, logoUrl: 'https://user:password@example.com' }),
    /credentials/
  )
  assert.throws(
    () =>
      validateArtist({
        ...artist,
        additionalAssets: Array(11).fill('https://example.com').join('\n')
      }),
    /10 additional/
  )
  assert.throws(() => validateArtist({ ...artist, artistName: '' }), /required/)
  assert.throws(() => validateArtist({ ...artist, idCode: 'not a code' }), /ID codes/)
  assert.deepEqual(validateStream({ title: 'Test', date: '2028-02-29' }), {
    title: 'Test',
    date: '2028-02-29'
  })
  for (const date of ['2026-02-29', '2026-13-01', 'bad date']) {
    assert.throws(() => validateStream({ title: 'Test', date }), /valid livestream date/)
  }
})

test('Firestore adapter persists submissions idempotently and checks closure inside transaction', async () => {
  const records = new Map()
  const ref = (path) => ({
    path,
    id: path.split('/').at(-1),
    collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) })
  })
  const db = {
    collection: (name) => ({ doc: (id) => ref(`${name}/${id}`) }),
    runTransaction: async (operation) =>
      operation({
        get: async (doc) => ({
          exists: records.has(doc.path),
          get: (field) => records.get(doc.path)?.[field]
        }),
        create: (doc, data) => {
          assert.equal(records.has(doc.path), false)
          records.set(doc.path, data)
        },
        update: (doc, data) => records.set(doc.path, { ...records.get(doc.path), ...data })
      })
  }
  const store = createLivestreamStore(db)
  const streamPath = `livestream_intakes/${id}`
  const artistPath = `${streamPath}/artists/${id}`
  records.set(streamPath, { open: true })
  assert.equal(await store.submitArtist(id, id, validateArtist(artist)), true)
  assert.equal(await store.submitArtist(id, id, validateArtist(artist)), true)
  await assert.rejects(
    store.submitArtist(id, id, validateArtist({ ...artist, artistName: 'Changed' })),
    { code: 'submission-conflict' }
  )
  assert.equal(records.get(artistPath).artistName, 'DJ Example')
  assert.ok(records.get(artistPath).submittedAt)
  assert.equal(await store.setOpen(id, false), true)
  assert.equal(await store.submitArtist(id, id, validateArtist(artist)), false)
  assert.equal(await store.setOpen('missing', true), false)
})
