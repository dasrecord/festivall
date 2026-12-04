import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createEmailHandler } from './email-handler.js'
import { createEmailStore } from './email-store.js'
import {
  emailKey,
  normalizeEmail,
  validateEmailContact,
  validateEmailPreview
} from './email-policy.js'
import { SMS_ADMIN_UID } from './admin-uids.js'

function fakeDatabase() {
  const records = new Map()
  let serial = 0
  const ref = (path) => ({
    path,
    id: path.split('/').at(-1),
    collection: (name) => collection(`${path}/${name}`)
  })
  const collection = (path) => ({ doc: (id = `audit-${++serial}`) => ref(`${path}/${id}`) })
  const snapshot = (r) => ({
    id: r.id,
    exists: records.has(r.path),
    data: () => structuredClone(records.get(r.path))
  })
  return {
    records,
    collection,
    getAll: async (...refs) => refs.map(snapshot),
    async runTransaction(fn) {
      const writes = []
      const tx = {
        get: async (r) => {
          assert.equal(writes.length, 0, 'Transactions read before writing')
          return snapshot(r)
        },
        set: (r, value) => writes.push([r, value, 'set']),
        create: (r, value) => writes.push([r, value, 'create']),
        update: (r, value) => writes.push([r, value, 'update'])
      }
      const result = await fn(tx)
      for (const [r, value, op] of writes) {
        if (op === 'create') assert.equal(records.has(r.path), false)
        records.set(
          r.path,
          op === 'update' ? { ...records.get(r.path), ...value } : structuredClone(value)
        )
      }
      return result
    }
  }
}
const contact = (overrides = {}) =>
  validateEmailContact({
    email: 'ARTIST@example.test',
    name: 'Artist',
    source: 'CSV',
    purpose: 'artist-outreach',
    consent: { status: 'express', evidence: 'Artist agreed to Festivall outreach' },
    ...overrides
  })

test('email addresses and purpose-specific consent are validated', () => {
  assert.equal(normalizeEmail(' Artist@EXAMPLE.test '), 'artist@example.test')
  for (const email of [
    'a@example.test,b@example.test',
    'a..b@example.test',
    'a@example',
    'a@example.test\nBcc: other@example.test'
  ])
    assert.throws(() => normalizeEmail(email))
  assert.throws(() => contact({ purpose: 'any' }), /purpose/)
  assert.throws(() => contact({ consent: { status: 'express', evidence: '' } }), /evidence/)
  assert.throws(
    () =>
      validateEmailPreview({
        purpose: 'promotion',
        contactIds: ['a'.repeat(64)],
        subject: 'a\nb',
        body: 'x'
      }),
    /single line/
  )
})

test('purpose consent and opt-outs remain separate and persist across imports', async () => {
  const db = fakeDatabase()
  const store = createEmailStore(db)
  const row = contact()
  const id = emailKey(row.email)
  await store.importContact(row, 'operator')
  const input = validateEmailPreview({
    purpose: 'promotion',
    contactIds: [id],
    subject: 'News',
    body: 'Hello'
  })
  assert.equal((await store.preview(input)).recipients.length, 0)
  await store.importContact(
    contact({
      purpose: 'promotion',
      consent: { status: 'express', evidence: 'Subscribed to promotions' }
    }),
    'operator'
  )
  assert.equal((await store.preview(input)).recipients.length, 1)
  await store.suppress(row.email, 'Requested unsubscribe', 'operator')
  await store.importContact(row, 'operator')
  assert.equal((await store.preview(input)).recipients.length, 0)
  assert.match((await store.preview(input)).excluded[0].reason, /Unsubscribed/)
  assert.equal(db.records.get(`email_desk/festivall/contacts/${id}`).suppressed, true)
})

test('an imported withdrawal cannot be undone by another purpose or reimport', async () => {
  const store = createEmailStore(fakeDatabase())
  const withdrawn = contact({ consent: { status: 'withdrawn', evidence: '' } })
  const id = emailKey(withdrawn.email)
  await store.importContact(withdrawn, 'operator')
  const result = await store.importContact(contact({ purpose: 'promotion' }), 'operator')
  assert.equal(result.suppressed, true)
  const preview = await store.preview(
    validateEmailPreview({ purpose: 'promotion', contactIds: [id], subject: 'News', body: 'Hello' })
  )
  assert.equal(preview.recipients.length, 0)
})

function harness({ ready = true, user = { uid: SMS_ADMIN_UID, auth_time: 1000 } } = {}) {
  const calls = []
  const store = {
    list: async () => ({ contacts: [] }),
    importContact: async (row) => {
      calls.push(row)
      return { id: emailKey(row.email) }
    },
    preview: async (row) => row,
    suppress: async (...args) => calls.push(args)
  }
  const handler = createEmailHandler({
    store,
    dataReady: () => ready,
    clock: () => 1000000,
    verifyToken: async () => user,
    logError: () => {}
  })
  const request = async (path, method, body, token = true) => {
    const res = {
      code: 200,
      set() {
        return this
      },
      status(code) {
        this.code = code
        return this
      },
      json(value) {
        this.body = value
        return this
      }
    }
    await handler(
      {
        path: `/api/email-desk${path}`,
        method,
        body,
        query: {},
        get: () => (token ? 'Bearer synthetic' : '')
      },
      res
    )
    return res
  }
  return { request, calls }
}

test('API enforces access, approval, recent review, and rejects live sending', async () => {
  assert.equal((await harness().request('/contacts', 'GET', null, false)).code, 401)
  assert.equal((await harness({ user: { uid: 'other' } }).request('/contacts', 'GET')).code, 403)
  assert.equal((await harness({ ready: false }).request('/contacts', 'GET')).code, 503)
  const stale = harness({ user: { uid: SMS_ADMIN_UID, auth_time: 0 } })
  assert.equal(
    (await stale.request('/contacts', 'POST', { reviewed: true, contacts: [contact()] })).code,
    428
  )
  const h = harness()
  assert.equal((await h.request('/contacts', 'POST', { contacts: [contact()] })).code, 400)
  assert.equal(
    (await h.request('/contacts', 'POST', { reviewed: true, contacts: [contact(), contact()] }))
      .code,
    400
  )
  assert.equal(h.calls.length, 0)
  assert.equal(
    (await h.request('/contacts', 'POST', { reviewed: true, contacts: [contact()] })).code,
    200
  )
  assert.equal((await h.request('/send', 'POST', {})).code, 409)
})
