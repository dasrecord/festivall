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
    cursor = null,
    filters = []
  ) {
    return {
      doc: (id = randomUUID()) => doc(`${path}/${id}`),
      add: async (data) => {
        const ref = doc(`${path}/${randomUUID()}`)
        await ref.create(data)
        return ref
      },
      orderBy: (key, order = 'asc') =>
        collection(path, typeof key === 'string' ? key : '__name__', order, limit, cursor, filters),
      limit: (size) => collection(path, field, direction, size, cursor, filters),
      startAfter: (key) => collection(path, field, direction, limit, key, filters),
      where: (key, operator, value) => {
        assert.equal(operator, '==')
        return collection(path, field, direction, limit, cursor, [...filters, [key, value]])
      },
      get: async () => {
        const docs = [...records.keys()]
          .filter((key) => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
          .map((key) => snapshot(doc(key)))
          .filter((s) => filters.every(([key, value]) => s.get(key) === value))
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
        return typeof ref.where === 'function' ? ref.get() : snapshot(ref)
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

const monday = Date.parse('2026-12-07T17:00:00Z') // 11:00 in America/Regina
const at = (seconds) => monday + seconds * 1000
async function liveCampaign(count, overrides = {}) {
  const db = database()
  const store = createSmsStore(db)
  const rows = Array.from({ length: count }, (_, i) =>
    row({ row: i + 1, phone: `+1306555${String(100 + i).padStart(4, '0')}`, name: `Person ${i}` })
  )
  await store.importChunk(randomUUID(), 0, rows, 'admin')
  const input = {
    ...campaign(),
    contactIds: rows.map((r) => phoneKey(r.phone)),
    startsAt: new Date(monday - 3600000).toISOString(),
    pacing: { ...DEFAULT_PACING, minDelaySeconds: 60, maxDelaySeconds: 60 },
    ...overrides
  }
  const id = randomUUID()
  await store.createDryRun(input, id, 'admin', (await store.plan(input)).fingerprint)
  await store.launch(id, 'admin')
  const state = async () => (await store.campaignDetails(id)).campaign
  const report = (m, outcome) =>
    store.report({
      campaignId: m.campaignId,
      recipientId: m.recipientId,
      claimId: m.claimId,
      outcome
    })
  return { db, store, id, rows, state, report }
}

test('live sending releases one paced message at a time and records every outcome', async () => {
  const { store, id, state, report } = await liveCampaign(3)
  assert.equal((await state()).status, 'running')
  const first = (await store.claim(at(0))).message
  assert.match(first.text, /^Hi Person/)
  assert.match(first.text, /Reply STOP\.$/)
  const early = await store.claim(at(1))
  assert.equal(early.reason, 'awaiting-report')
  await report(first, 'accepted')
  const paced = await store.claim(at(1))
  assert.equal(paced.reason, 'pacing')
  assert.equal(paced.wait, 59)
  assert.deepEqual(await report(first, 'accepted'), { ok: true })
  await assert.rejects(report(first, 'rejected'), /no longer current/)
  const second = (await store.claim(at(61))).message
  await report(second, 'rejected')
  const third = (await store.claim(at(122))).message
  await report(third, 'accepted')
  assert.equal(new Set([first.phone, second.phone, third.phone]).size, 3)
  assert.equal((await store.claim(at(183))).reason, 'completed')
  const done = await state()
  assert.deepEqual([done.status, done.sentCount, done.failedCount], ['completed', 2, 1])
  assert.equal((await store.claim(at(300))).reason, 'idle')
  assert.equal(id, done.id)
})

test('a STOP or suppression after launch is honoured at send time', async () => {
  const { store, rows, state, report } = await liveCampaign(3)
  await store.suppress(rows[0].phone, 'replied STOP', 'admin')
  const sent = []
  for (let i = 0; i < 8; i++) {
    const result = await store.claim(at(i * 61))
    if (result.message) {
      sent.push(result.message.phone)
      await report(result.message, 'accepted')
    }
  }
  assert.equal(sent.length, 2)
  assert.ok(!sent.includes(rows[0].phone))
  const done = await state()
  assert.deepEqual([done.status, done.skippedCount, done.sentCount], ['completed', 1, 2])
})

test('emergency pause, pause and ending a sequence all stop releases immediately', async () => {
  const { store, id, state } = await liveCampaign(3)
  await store.emergencyPause('admin')
  assert.equal((await store.claim(at(0))).reason, 'paused')
  await assert.rejects(store.launch(id, 'admin'), /emergency pause is active/)
  await store.clearEmergencyPause('admin')
  await store.campaignAction(id, 'pause', 'admin')
  assert.equal((await store.claim(at(0))).reason, 'idle')
  await store.campaignAction(id, 'resume', 'admin')
  const message = (await store.claim(at(0))).message
  assert.ok(message)
  await store.campaignAction(id, 'cancel', 'admin')
  assert.equal((await state()).status, 'cancelled')
  assert.equal((await store.claim(at(120))).reason, 'expired-claim')
  assert.equal((await store.claim(at(121))).reason, 'idle')
})

test('quiet hours, the daily limit and the rolling window gate every release', async () => {
  const limited = await liveCampaign(4, {
    pacing: { ...DEFAULT_PACING, minDelaySeconds: 1, maxDelaySeconds: 1, dailyLimit: 2 }
  })
  assert.equal((await limited.store.claim(at(-7200))).reason, 'scheduled')
  assert.equal((await limited.store.claim(at(36000))).reason, 'outside-hours')
  await limited.report((await limited.store.claim(at(0))).message, 'accepted')
  await limited.report((await limited.store.claim(at(5))).message, 'accepted')
  assert.equal((await limited.store.claim(at(10))).reason, 'daily-limit')
  const tuesday = at(86400)
  assert.ok((await limited.store.claim(tuesday)).message)

  const windowed = await liveCampaign(3, {
    pacing: { ...DEFAULT_PACING, minDelaySeconds: 1, maxDelaySeconds: 1, maxMessages: 1 }
  })
  await windowed.report((await windowed.store.claim(at(0))).message, 'accepted')
  const blocked = await windowed.store.claim(at(5))
  assert.equal(blocked.reason, 'window-limit')
  assert.ok(blocked.wait > 3590)
})

test('multiple runs rotate variants, wait out the gap, and finish after the last run', async () => {
  const { store, state, report } = await liveCampaign(2, {
    variants: ['A {name}', 'B {name}'],
    runs: 2,
    runGapHours: 24
  })
  const run1 = new Map()
  for (const seconds of [0, 61]) {
    const { message } = await store.claim(at(seconds))
    run1.set(message.phone, message.text[0])
    await report(message, 'accepted')
  }
  assert.equal((await store.claim(at(122))).reason, 'run-completed')
  assert.equal((await state()).currentRun, 2)
  assert.equal((await store.claim(at(3600))).reason, 'scheduled')
  const nextDay = at(86400 + 600)
  for (const seconds of [0, 61]) {
    const { message } = await store.claim(nextDay + seconds * 1000)
    assert.notEqual(message.text[0], run1.get(message.phone))
    await report(message, 'accepted')
  }
  assert.equal((await store.claim(nextDay + 122000)).reason, 'completed')
  assert.equal((await state()).sentCount, 4)
})

test('an unconfirmed send is never resent: the campaign pauses and the claim goes stale', async () => {
  const { store, id, state, report } = await liveCampaign(2)
  const lost = (await store.claim(at(0))).message
  assert.equal((await store.claim(at(200))).reason, 'expired-claim')
  const paused = await state()
  assert.equal(paused.status, 'paused')
  assert.match(paused.pauseReason, /unknown outcome/)
  await assert.rejects(report(lost, 'accepted'), /no longer current/)
  await store.campaignAction(id, 'resume', 'admin')
  const sent = []
  for (let i = 1; i < 5; i++) {
    const result = await store.claim(at(200 + i * 61))
    if (result.message) sent.push(result.message.phone)
    if (result.message) await report(result.message, 'accepted')
  }
  assert.equal(sent.length, 1)
  assert.ok(!sent.includes(lost.phone))
  assert.equal((await state()).unknownCount, 1)
})

test('repeated gateway rejections auto-pause the campaign; an unknown report pauses at once', async () => {
  const failing = await liveCampaign(7)
  for (let i = 0; i < 5; i++)
    await failing.report((await failing.store.claim(at(i * 61))).message, 'rejected')
  const stopped = await failing.state()
  assert.equal(stopped.status, 'paused')
  assert.match(stopped.pauseReason, /5 consecutive/)
  assert.equal(stopped.failedCount, 5)

  const unsure = await liveCampaign(2)
  await unsure.report((await unsure.store.claim(at(0))).message, 'unknown')
  assert.equal((await unsure.state()).status, 'paused')
})

test('final authorization blocks a STOP, pause or cancellation after a claim', async () => {
  for (const action of ['STOP', 'pause', 'cancel', 'emergency']) {
    const { store, id, report, state } = await liveCampaign(1)
    const { message } = await store.claim(at(0))
    if (action === 'STOP') await store.suppress(message.phone, 'STOP', 'admin')
    else if (action === 'emergency') await store.emergencyPause('admin')
    else await store.campaignAction(id, action, 'admin')
    assert.deepEqual(await store.authorize(message, at(1)), { allowed: false })
    await assert.rejects(report(message, 'accepted'), /no longer current/)
    assert.equal((await state()).sentCount, 0)
  }
  const live = await liveCampaign(1)
  const { message } = await live.store.claim(at(0))
  assert.deepEqual(await live.store.authorize(message, at(1)), { allowed: true })
  await assert.rejects(live.store.authorize(message, at(120)), /no longer current/)
})

test('a recipient blocked by pause can be retried after resuming', async () => {
  for (const action of ['pause', 'emergency']) {
    const live = await liveCampaign(1)
    const { message } = await live.store.claim(at(0))
    if (action === 'pause') await live.store.campaignAction(live.id, 'pause', 'admin')
    else await live.store.emergencyPause('admin')
    assert.deepEqual(await live.store.authorize(message, at(1)), { allowed: false })
    if (action === 'pause') await live.store.campaignAction(live.id, 'resume', 'admin')
    else await live.store.clearEmergencyPause('admin')
    const retried = await live.store.claim(at(61))
    assert.equal(retried.message.phone, message.phone)
    await live.report(retried.message, 'accepted')
    assert.equal((await live.store.claim(at(122))).reason, 'completed')
  }
})

test('an outstanding claim blocks all workers even after its pacing delay elapses', async () => {
  const { store, db, report } = await liveCampaign(2)
  const { message } = await store.claim(at(0))
  assert.equal((await createSmsStore(db).claim(at(61))).reason, 'awaiting-report')
  await report(message, 'accepted')
  assert.ok((await createSmsStore(db).claim(at(61))).message)
})

test('the rendered variant controls segment limits, and the global daily cap counts segments', async () => {
  const live = await liveCampaign(2, {
    variants: ['Short', 'a'.repeat(160)],
    pacing: { ...DEFAULT_PACING, minDelaySeconds: 1, maxDelaySeconds: 1, maxSegments: 2 }
  })
  await live.report((await live.store.claim(at(0))).message, 'accepted')
  const limited = await live.store.claim(at(5))
  assert.equal(limited.reason, 'segment-limit')
  const { message } = await live.store.claim(at(3601))
  assert.ok(message.text.startsWith('a'.repeat(160)))
  const recipient = (await live.store.campaignDetails(live.id)).recipients.find(
    (r) => r.contactId === message.recipientId
  )
  assert.equal(recipient.segments, 2)
  await live.report(message, 'accepted')

  const capped = await liveCampaign(1, { variants: ['a'.repeat(160)] })
  capped.db.records.set('sms_desk/reunion/system/rate', {
    day: '12/7/2026',
    count: 1,
    segments: 499,
    recent: []
  })
  // Use the same canonical date format as the backend, independent of ICU locale output.
  capped.db.records.get('sms_desk/reunion/system/rate').day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Regina'
  }).format(monday)
  assert.equal((await capped.store.claim(at(0))).reason, 'daily-segment-limit')
  assert.equal((await capped.state()).sentCount, 0)
})

test('shorter campaign windows do not erase history needed by longer windows', async () => {
  const live = await liveCampaign(3, {
    pacing: { ...DEFAULT_PACING, minDelaySeconds: 1, maxDelaySeconds: 1, windowMinutes: 120 }
  })
  await live.report((await live.store.claim(at(0))).message, 'accepted')
  const path = `sms_desk/reunion/campaigns/${live.id}`
  live.db.records.get(path).pacing.windowMinutes = 1
  await live.report((await live.store.claim(at(61))).message, 'accepted')
  live.db.records.get(path).pacing.windowMinutes = 120
  live.db.records.get(path).pacing.maxMessages = 2
  assert.equal((await live.store.claim(at(122))).reason, 'window-limit')
  assert.equal(live.db.records.get('sms_desk/reunion/system/rate').recent.length, 2)
})

test('changing a campaign time zone cannot reset the shared daily budget', async () => {
  const live = await liveCampaign(2, {
    pacing: {
      ...DEFAULT_PACING,
      days: [0, 1, 2, 3, 4, 5, 6],
      startHour: 0,
      endHour: 24,
      dailyLimit: 1
    }
  })
  const late = Date.parse('2026-12-08T05:00:00Z')
  await live.report((await live.store.claim(late)).message, 'accepted')
  live.db.records.get(`sms_desk/reunion/campaigns/${live.id}`).pacing.timeZone = 'America/Toronto'
  assert.equal((await live.store.claim(late + 120000)).reason, 'daily-limit')
})

test('a finished run completes even when its daily budget is exhausted', async () => {
  const live = await liveCampaign(1, {
    pacing: { ...DEFAULT_PACING, dailyLimit: 1 }
  })
  await live.report((await live.store.claim(at(0))).message, 'accepted')
  assert.equal((await live.store.claim(at(120))).reason, 'completed')
})

test('active sequences remain visible when newer reviews fill the history page', async () => {
  const live = await liveCampaign(1)
  live.db.records.get(`sms_desk/reunion/campaigns/${live.id}`).createdAt = '2020-01-01'
  for (let i = 0; i < 51; i++)
    live.db.records.set(`sms_desk/reunion/campaigns/${randomUUID()}`, {
      createdAt: '2026-12-10',
      status: 'dry-run-complete'
    })
  assert.ok((await live.store.summary()).campaigns.some((c) => c.id === live.id))
})
