import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWeddingDraftHandler, WEDDING_DRAFT_DAYS } from './wedding-drafts.js'

const start = new Date('2027-01-01T00:00:00.000Z')

function harness({ codes = ['abc12'], makeCodeFails = false } = {}) {
  const records = new Map()
  const relayCalls = []
  const logs = []
  let clock = start
  let nextCode = [...codes]
  const store = {
    find: async (code) => records.get(code) ?? null,
    create: async (code, data) => {
      if (records.has(code)) throw new Error('exists')
      records.set(code, data)
    },
    update: async (code, data) => {
      records.set(code, { ...records.get(code), ...data })
    }
  }
  const handler = createWeddingDraftHandler({
    store,
    postRelay: async (path, body) => {
      relayCalls.push({ path, body })
      return true
    },
    now: () => clock,
    makeCode: () => (makeCodeFails ? 'zzz99' : nextCode.shift() ?? 'fff00'),
    logError: (error) => logs.push(error)
  })
  const advance = (ms) => {
    clock = new Date(clock.getTime() + ms)
  }
  return { handler, records, relayCalls, logs, advance }
}

function invoke(handler, { method = 'POST', path = '/api/wedding-draft/save', body = {} } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    payload: undefined,
    set(name, value) {
      this.headers[name] = value
      return this
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(data) {
      this.payload = data
      return this
    }
  }
  return handler({ method, path, body }, res).then(() => res)
}

const draft = { contact: { email: 'couple@example.com' }, services: ['dj'] }

test('saving a new draft emails a code and stores the draft with expiry', async () => {
  const { handler, records, relayCalls } = harness()
  const res = await invoke(handler, { body: { email: ' Couple@Example.com ', draft } })

  assert.equal(res.statusCode, 200)
  assert.equal(res.payload.code, 'abc12')
  assert.equal(res.payload.updated, false)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.equal(relayCalls.length, 1)
  assert.equal(relayCalls[0].path, '/wedding_email')
  assert.equal(relayCalls[0].body.value1, 'couple@example.com')
  assert.match(relayCalls[0].body.value3, /abc12/)

  const stored = records.get('abc12')
  assert.equal(stored.email, 'couple@example.com')
  assert.deepEqual(stored.draft, draft)
  const expected = new Date(start.getTime() + WEDDING_DRAFT_DAYS * 86400000).toISOString()
  assert.equal(stored.expiresAt, expected)
})

test('saving with an existing code updates the draft and does not send another email', async () => {
  const { handler, records, relayCalls } = harness()
  await invoke(handler, { body: { email: 'couple@example.com', draft } })
  const res = await invoke(handler, {
    body: {
      code: 'ABC12',
      email: 'couple@example.com',
      draft: { ...draft, services: ['dj', 'cocktail'] }
    }
  })

  assert.equal(res.statusCode, 200)
  assert.equal(res.payload.updated, true)
  assert.equal(relayCalls.length, 1)
  assert.deepEqual(records.get('abc12').draft.services, ['dj', 'cocktail'])
})

test('updating with the wrong email is rejected with the generic message', async () => {
  const { handler, records } = harness()
  await invoke(handler, { body: { email: 'couple@example.com', draft } })
  const res = await invoke(handler, {
    body: { code: 'abc12', email: 'other@example.com', draft: { services: [] } }
  })

  assert.equal(res.statusCode, 404)
  assert.match(res.payload.error, /do not match/)
  assert.deepEqual(records.get('abc12').draft, draft)
})

test('loading returns the draft only when code and email match', async () => {
  const { handler } = harness()
  await invoke(handler, { body: { email: 'couple@example.com', draft } })

  const ok = await invoke(handler, {
    path: '/api/wedding-draft/load',
    body: { code: 'abc12', email: 'COUPLE@example.com' }
  })
  assert.equal(ok.statusCode, 200)
  assert.deepEqual(ok.payload.draft, draft)

  const wrong = await invoke(handler, {
    path: '/api/wedding-draft/load',
    body: { code: 'abc12', email: 'nobody@example.com' }
  })
  assert.equal(wrong.statusCode, 404)
  assert.equal(wrong.payload.error, 'That code and email do not match a saved draft.')

  const missing = await invoke(handler, {
    path: '/api/wedding-draft/load',
    body: { code: 'zzzzz', email: 'couple@example.com' }
  })
  assert.equal(missing.payload.error, wrong.payload.error)
})

test('expired drafts cannot be loaded or updated', async () => {
  const { handler, advance } = harness()
  await invoke(handler, { body: { email: 'couple@example.com', draft } })
  advance(WEDDING_DRAFT_DAYS * 86400000)

  const load = await invoke(handler, {
    path: '/api/wedding-draft/load',
    body: { code: 'abc12', email: 'couple@example.com' }
  })
  assert.equal(load.statusCode, 404)

  const update = await invoke(handler, {
    body: { code: 'abc12', email: 'couple@example.com', draft }
  })
  assert.equal(update.statusCode, 404)
})

test('invalid email, missing draft, and oversized draft are rejected', async () => {
  const { handler, relayCalls } = harness()

  const badEmail = await invoke(handler, { body: { email: 'not-an-email', draft } })
  assert.equal(badEmail.statusCode, 400)

  const noDraft = await invoke(handler, { body: { email: 'couple@example.com' } })
  assert.equal(noDraft.statusCode, 400)

  const huge = await invoke(handler, {
    body: { email: 'couple@example.com', draft: { notes: 'x'.repeat(70000) } }
  })
  assert.equal(huge.statusCode, 413)
  assert.equal(relayCalls.length, 0)
})

test('unknown paths and methods are rejected', async () => {
  const { handler } = harness()
  const notFound = await invoke(handler, {
    path: '/api/other',
    body: { email: 'couple@example.com' }
  })
  assert.equal(notFound.statusCode, 404)

  const wrongMethod = await invoke(handler, { method: 'GET' })
  assert.equal(wrongMethod.statusCode, 405)
  assert.equal(wrongMethod.headers.Allow, 'POST')
})

test('a failed email send does not store a draft', async () => {
  const records = new Map()
  const logs = []
  const handler = createWeddingDraftHandler({
    store: {
      find: async (code) => records.get(code) ?? null,
      create: async (code, data) => records.set(code, data),
      update: async () => {}
    },
    postRelay: async () => {
      throw new Error('relay down')
    },
    now: () => start,
    makeCode: () => 'abc12',
    logError: (error) => logs.push(error)
  })
  const res = await invoke(handler, { body: { email: 'couple@example.com', draft } })

  assert.equal(res.statusCode, 500)
  assert.equal(records.size, 0)
  assert.equal(logs.length, 1)
})

test('a skipped email send (notifications disabled) does not store a draft', async () => {
  const records = new Map()
  const handler = createWeddingDraftHandler({
    store: {
      find: async (code) => records.get(code) ?? null,
      create: async (code, data) => records.set(code, data),
      update: async () => {}
    },
    postRelay: async () => false,
    now: () => start,
    makeCode: () => 'abc12'
  })
  const res = await invoke(handler, { body: { email: 'couple@example.com', draft } })

  assert.equal(res.statusCode, 503)
  assert.equal(records.size, 0)
})

test('code collisions retry with a fresh code', async () => {
  const { handler, records } = harness({ codes: ['abc12', 'abc12', 'def34'] })
  await invoke(handler, { body: { email: 'first@example.com', draft } })
  const res = await invoke(handler, { body: { email: 'second@example.com', draft } })

  assert.equal(res.payload.code, 'def34')
  assert.equal(records.get('def34').email, 'second@example.com')
})
