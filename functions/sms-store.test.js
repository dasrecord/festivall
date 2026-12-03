import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createSmsStore, phoneKey } from './sms-store.js'
import { DEFAULT_PACING } from './sms-policy.js'
import { webhookEvents } from './sms-webhook.js'

// Transaction double enforces Firestore's read-before-write rule and atomic commits.
function database() {
  const records = new Map()
  let failCommit = false
  const snapshot = (ref) => ({
    id: ref.id,
    ref,
    exists: records.has(ref.path),
    data: () => structuredClone(records.get(ref.path)),
    get: (field) => field.split('.').reduce((value, key) => value?.[key], records.get(ref.path))
  })
  function commit(writes) {
    const staged = new Map(records)
    for (const [kind, ref, data] of writes) {
      if (kind === 'create' && staged.has(ref.path))
        throw Object.assign(new Error('Already exists'), { code: 6 })
      if (kind === 'update' && !staged.has(ref.path)) throw new Error('Missing record')
      const result = kind === 'update' ? structuredClone(staged.get(ref.path)) : {}
      for (const [field, value] of Object.entries(data)) {
        const path = field.split('.')
        let target = result
        for (const key of path.slice(0, -1)) target = target[key] ||= {}
        target[path[path.length - 1]] = structuredClone(value)
      }
      staged.set(ref.path, result)
    }
    if (failCommit) {
      failCommit = false
      throw new Error('Simulated persistence failure')
    }
    records.clear()
    staged.forEach((value, key) => records.set(key, value))
  }
  function doc(path) {
    return {
      path,
      id: path.split('/').at(-1),
      collection: (name) => collection(`${path}/${name}`),
      get: async () => snapshot(doc(path)),
      create: async (data) => commit([['create', doc(path), data]]),
      set: async (data) => commit([['set', doc(path), data]])
    }
  }
  function collection(
    path,
    field = '__name__',
    direction = 'asc',
    limit = Infinity,
    cursor = null
  ) {
    return {
      doc: (id = randomUUID()) => doc(`${path}/${id}`),
      add: async (data) => {
        const ref = doc(`${path}/${randomUUID()}`)
        await ref.create(data)
        return ref
      },
      orderBy: (key, order = 'asc') =>
        collection(path, typeof key === 'string' ? key : '__name__', order, limit, cursor),
      limit: (size) => collection(path, field, direction, size, cursor),
      startAfter: (key) => collection(path, field, direction, limit, key),
      get: async () => {
        const docs = [...records.keys()]
          .filter((key) => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
          .map((key) => snapshot(doc(key)))
          .sort(
            (a, b) =>
              String(field === '__name__' ? a.id : a.get(field)).localeCompare(
                String(field === '__name__' ? b.id : b.get(field))
              ) * (direction === 'desc' ? -1 : 1)
          )
          .filter((s) => !cursor || s.id > cursor)
          .slice(0, limit)
        return { docs, size: docs.length }
      }
    }
  }
  const writer = () => {
    const writes = []
    return {
      set: (ref, data) => writes.push(['set', ref, data]),
      create: (ref, data) => writes.push(['create', ref, data]),
      update: (ref, data) => writes.push(['update', ref, data]),
      get: async (ref) => {
        if (writes.length) throw new Error('Firestore forbids reads after writes in a transaction')
        return snapshot(ref)
      },
      commit: async () => commit(writes)
    }
  }
  return {
    records,
    failNextCommit: () => {
      failCommit = true
    },
    collection,
    getAll: async (...refs) => refs.map(snapshot),
    runTransaction: async (action) => {
      const tx = writer()
      const result = await action(tx)
      await tx.commit()
      return result
    },
    batch: writer
  }
}
const row = (overrides = {}) => ({
  row: 1,
  phone: '+13065550100',
  name: 'Test Person',
  source: 'Synthetic CSV',
  tags: ['test'],
  timeZone: 'America/Regina',
  consent: { status: 'express', evidence: 'Synthetic evidence', consentedAt: '' },
  ...overrides
})
const campaign = () => ({
  title: 'Synthetic',
  contactIds: [phoneKey(row().phone)],
  variants: ['Hi {name}'],
  footer: 'Reunion. Reply STOP.',
  batchSize: 25,
  startsAt: new Date().toISOString(),
  pacing: { ...DEFAULT_PACING }
})

test('imports are durable and idempotent across devices; changed chunks and rows cannot overwrite history', async () => {
  const db = database()
  const first = createSmsStore(db)
  const second = createSmsStore(db)
  const id = randomUUID()
  const result = await first.importChunk(id, 0, [row()], 'admin')
  assert.equal(result[0].action, 'created')
  assert.deepEqual(await second.importChunk(id, 0, [row()], 'admin'), result)
  assert.equal((await second.listContacts()).contacts.length, 1)
  await assert.rejects(
    second.importChunk(id, 0, [row({ name: 'Changed' })], 'admin'),
    /different rows/
  )
  await second.importChunk(
    randomUUID(),
    0,
    [row({ source: 'Second CSV', name: 'Conflicting name' })],
    'admin'
  )
  const saved = (await first.listContacts()).contacts[0]
  assert.equal(saved.name, 'Test Person')
  assert.deepEqual(saved.sources, ['Synthetic CSV', 'Second CSV'])
})
test('failed imports roll back and can be retried without creating duplicate contacts', async () => {
  const db = database()
  const store = createSmsStore(db)
  const id = randomUUID()
  db.failNextCommit()
  await assert.rejects(store.importChunk(id, 0, [row()], 'admin'), /persistence failure/)
  assert.equal((await store.listContacts()).contacts.length, 0)
  await store.importChunk(id, 0, [row()], 'admin')
  assert.equal((await store.listContacts()).contacts.length, 1)
})
test('an interrupted chunk locks its payload and resumes already-confirmed rows safely', async () => {
  const db = database()
  const transaction = db.runTransaction
  let attempts = 0
  db.runTransaction = async (action) => {
    if (++attempts === 3) throw new Error('Simulated second-row failure')
    return transaction(action)
  }
  const store = createSmsStore(db)
  const id = randomUUID()
  const rows = [row(), row({ row: 2, phone: '+13065550101', name: 'Second Person' })]
  await assert.rejects(store.importChunk(id, 0, rows, 'admin'), /second-row failure/)
  assert.equal((await store.listContacts()).contacts.length, 1)
  await assert.rejects(
    store.importChunk(id, 0, [row({ name: 'Changed' })], 'admin'),
    /different rows/
  )
  const result = await store.importChunk(id, 0, rows, 'admin')
  assert.equal(result.length, 2)
  assert.equal((await store.listContacts()).contacts.length, 2)
})

test('STOP is durable, deduplicated, suppresses unknown numbers and survives later express-consent imports', async () => {
  const db = database()
  const store = createSmsStore(db)
  const event = webhookEvents(
    {
      event: 'sms:received',
      deviceId: 'test-device',
      payload: {
        messageId: 'incoming-1',
        phoneNumber: row().phone,
        message: 'STOP',
        receivedAt: new Date().toISOString()
      }
    },
    'test-device'
  )[0]
  await store.recordWebhook(event)
  await createSmsStore(db).recordWebhook(event)
  assert.equal((await store.summary()).inbox.length, 1)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  const saved = (await store.listContacts()).contacts[0]
  assert.equal(saved.suppressed, true)
  assert.equal(saved.consent.status, 'withdrawn')
  await assert.rejects(store.reviewConsent(saved.id, row().consent, 'admin'), /cannot be cleared/)
  assert.equal((await store.plan(campaign())).eligibleCount, 0)
})
test('shortcode inbox entries are retained without blocking normal STOP suppression', async () => {
  const db = database()
  const store = createSmsStore(db)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  const events = webhookEvents(
    {
      event: 'sms:batch:received',
      deviceId: 'test-device',
      payload: {
        messages: [
          {
            messageId: 'short-1',
            phoneNumber: '35533',
            message: 'STOP',
            receivedAt: new Date().toISOString()
          },
          {
            messageId: 'normal-1',
            phoneNumber: row().phone,
            message: 'STOP',
            receivedAt: new Date().toISOString()
          }
        ]
      }
    },
    'test-device'
  )
  for (const event of events) await store.recordWebhook(event)
  const messages = (await store.summary()).inbox
  assert.equal(messages.length, 2)
  assert.equal(messages.find((m) => m.sender === '35533').status, 'non-addressable-needs-review')
  assert.equal((await store.plan(campaign())).eligibleCount, 0)
})

test('a contact-level suppression flag cannot be cleared by reimport after an incomplete restore', async () => {
  const db = database()
  const store = createSmsStore(db)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  db.records.get(`sms_desk/reunion/contacts/${phoneKey(row().phone)}`).suppressed = true
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  const contact = (await store.listContacts()).contacts[0]
  assert.equal(contact.suppressed, true)
  assert.equal(contact.consent.status, 'withdrawn')
  assert.equal((await store.plan(campaign())).eligibleCount, 0)
})

test('manual suppression immediately changes eligibility and cannot be undone through reimport', async () => {
  const db = database()
  const store = createSmsStore(db)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  assert.equal((await store.plan(campaign())).eligibleCount, 1)
  await store.suppress(row().phone, 'Recipient request', 'admin')
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  assert.equal((await store.plan(campaign())).eligibleCount, 0)
})
test('dry runs freeze reviewed recipients, contain zero sends, and retries preserve one campaign', async () => {
  const db = database()
  const store = createSmsStore(db)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  const input = campaign()
  const preview = await store.plan(input)
  const id = randomUUID()
  const result = await store.createDryRun(input, id, 'admin', preview.fingerprint)
  assert.equal(result.status, 'dry-run-complete')
  assert.equal(result.sentCount, 0)
  assert.deepEqual(await store.createDryRun(input, id, 'admin', preview.fingerprint), result)
  const details = await store.campaignDetails(id)
  assert.equal(details.recipients[0].message, preview.recipients[0].message)
  assert.equal(details.recipients[0].status, 'preview-only')
  await store.campaignAction(id, 'pause', 'admin')
  await store.campaignAction(id, 'resume', 'admin')
  await store.campaignAction(id, 'cancel', 'admin')
  assert.equal((await store.campaignDetails(id)).campaign.status, 'cancelled')
  await assert.rejects(store.campaignAction(id, 'resume', 'admin'), /Cannot resume/)
})
test('a suppression arriving after preview invalidates review before persistence', async () => {
  const db = database()
  const store = createSmsStore(db)
  await store.importChunk(randomUUID(), 0, [row()], 'admin')
  const input = campaign()
  const preview = await store.plan(input)
  await store.suppress(row().phone, 'STOP', 'admin')
  await assert.rejects(
    store.createDryRun(input, randomUUID(), 'admin', preview.fingerprint),
    /changed since preview/
  )
  assert.equal((await store.summary()).campaigns.length, 0)
})
test('legacy Firebase consent is unknown unless complete; malformed records show review evidence', async () => {
  const db = database()
  await db
    .collection('participants_2027')
    .doc('raw-only')
    .set({
      contact: { fullname: 'Raw Phone', phone_raw: '3065550102' },
      applicant_types: 'Volunteer',
      sms_consent: { opted_in: true, consent_version: 'v1', consented_at: '2025-06-01' }
    })
  await db
    .collection('participants_2027')
    .doc('old')
    .set({ contact: { fullname: 'Old', phone: row().phone } })
  await db
    .collection('participants_2027')
    .doc('invalid')
    .set({
      contact: { phone: row().phone },
      sms_consent: { opted_in: true, consent_version: 'v1', consented_at: 'bad' }
    })
  const candidates = await createSmsStore(db).firebaseCandidates('participants_2027')
  assert.equal(candidates.find((c) => c.sourceId === 'raw-only').phone, '+13065550102')
  assert.equal(candidates.find((c) => c.sourceId === 'raw-only').consent.status, 'express')
  assert.deepEqual(candidates.find((c) => c.sourceId === 'raw-only').tags, ['Volunteer'])
  assert.equal(candidates.find((c) => c.sourceId === 'old').consent.status, 'unknown')
  assert.match(candidates.find((c) => c.sourceId === 'invalid').consent.evidence, /needs review/)
})
