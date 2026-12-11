import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_PACING,
  normalizePhone,
  smsSegments,
  validateConsent,
  validateCampaign,
  validateContact,
  validatePacing,
  planCampaign,
  renderMessage,
  withinHours
} from './sms-policy.js'

const start = Date.parse('2026-12-07T16:00:00Z')
const contact = (index = 0, overrides = {}) => ({
  id: index.toString(16).padStart(64, '0'),
  name: `Person ${index}`,
  phone: `+1306555${String(100 + index).padStart(4, '0')}`,
  timeZone: 'America/Regina',
  consent: { status: 'express', evidence: 'Synthetic test consent record' },
  ...overrides
})
const input = (list, overrides = {}) => ({
  title: 'Test campaign',
  contactIds: list.map((c) => c.id),
  variants: ['Hi {first_name}'],
  footer: 'Reunion. Reply STOP.',
  batchSize: 25,
  startsAt: new Date(start).toISOString(),
  pacing: { ...DEFAULT_PACING, days: [...DEFAULT_PACING.days] },
  ...overrides
})

test('phone normalization validates NANP and international numbers without extensions or surrounding prose', () => {
  assert.equal(normalizePhone('(306) 555-0100'), '+13065550100')
  assert.equal(normalizePhone('+44 20 7946 0018'), '+442079460018')
  for (const value of ['123', 'call (306) 555-0100 please', '3065550100 ext 2', '', undefined])
    assert.equal(normalizePhone(value), null)
  assert.throws(() => normalizePhone('3065550100', 'guess'), /Select Canada/)
})

test('consent requires evidence and cannot claim a future date', () => {
  assert.throws(() => validateConsent({ status: 'express', evidence: '' }), /evidence/)
  assert.throws(
    () => validateConsent({ status: 'express', evidence: 'x', consentedAt: '2999-01-01' }),
    /past/
  )
  assert.equal(validateConsent({ status: 'unknown', evidence: '' }).status, 'unknown')
  assert.equal(
    validateConsent({ status: 'express', evidence: 'Existing written SMS consent' }).status,
    'express'
  )
})

test('contacts and pacing reject malformed inputs rather than accepting silent defaults', () => {
  assert.throws(() => validateContact({ phone: '123' }), /Invalid phone/)
  assert.throws(() => validatePacing({ ...DEFAULT_PACING, minDelaySeconds: 0 }), /integer/)
  assert.throws(() => validatePacing({ ...DEFAULT_PACING, maxDelaySeconds: 29 }), /Maximum delay/)
  assert.throws(() => validatePacing({ ...DEFAULT_PACING, dailyLimit: 501 }), /dailyLimit/)
  assert.throws(() => validatePacing({ ...DEFAULT_PACING, days: [] }), /sending day/)
  assert.throws(() => validatePacing({ ...DEFAULT_PACING, timeZone: 'guess' }), /IANA/)
  assert.throws(
    () => validatePacing({ ...DEFAULT_PACING, startHour: 19, endHour: 10 }),
    /start before/
  )
})

test('GSM-7 extension and Unicode multipart thresholds include UTF-16 emoji units', () => {
  assert.equal(smsSegments('a'.repeat(160)).segments, 1)
  assert.equal(smsSegments('a'.repeat(161)).segments, 2)
  assert.equal(smsSegments('^'.repeat(80)).segments, 1)
  assert.equal(smsSegments('^'.repeat(81)).segments, 2)
  assert.equal(smsSegments('—'.repeat(70)).segments, 1)
  assert.equal(smsSegments('—'.repeat(71)).segments, 2)
  assert.equal(smsSegments('😀'.repeat(36)).segments, 2)
  assert.equal(smsSegments('€').encoding, 'GSM-7')
  assert.equal(smsSegments('a'.repeat(152) + '^' + 'a'.repeat(152)).segments, 3)
  assert.equal(smsSegments('—'.repeat(66) + '😀' + '—'.repeat(66)).segments, 3)
})

test('templates use approved fields, fallback names, and the full footer', () => {
  assert.equal(
    renderMessage('Hi {first_name} / {name}', { name: 'Pat Example' }, 'STOP'),
    'Hi Pat / Pat Example\n\nSTOP'
  )
  assert.equal(renderMessage('Hi {name}', {}, 'STOP'), 'Hi friend\n\nSTOP')
  assert.equal(
    renderMessage('Hi {name}', { name: 'Pat {Example}' }, 'STOP'),
    'Hi Pat {Example}\n\nSTOP'
  )
  assert.throws(() => renderMessage('Hi {ticket_secret}', {}, 'STOP'), /Unsupported/)
  assert.throws(() => renderMessage('Hi {name', {}, 'STOP'), /Unmatched/)
})

test('planning deduplicates and excludes unknown consent, withdrawals, invalid and missing contacts', () => {
  const list = [
    contact(0),
    contact(1, { consent: { status: 'unknown' } }),
    contact(2, { consent: { status: 'withdrawn' } }),
    contact(3, { phone: 'bad' }),
    contact(4, { phone: contact(0).phone }),
    contact(5)
  ]
  const plan = planCampaign(
    input(list, { contactIds: [...list.map((c) => c.id), 'f'.repeat(64)] }),
    list,
    new Set([contact(5).phone]),
    start
  )
  assert.equal(plan.eligibleCount, 1)
  assert.equal(plan.excluded.length, 6)
  assert.deepEqual(
    plan.excluded.map((e) => e.reason),
    ['consent-review', 'opted-out', 'invalid-number', 'duplicate', 'opted-out', 'missing-contact']
  )
})

test('428 contacts have exact batch counts, segment totals and rolling-window completion estimates', () => {
  const list = Array.from({ length: 428 }, (_, i) => contact(i))
  const plan = planCampaign(
    input(list, { variants: ['Hi {name}', 'Hello {name}'] }),
    list,
    new Set(),
    start
  )
  assert.equal(plan.eligibleCount, 428)
  assert.equal(plan.batchCount, 18)
  assert.equal(plan.recipients[25].batch, 2)
  assert.equal(plan.recipients[427].variantIndex, 1)
  assert.equal(plan.segmentCount, 428)
  assert.equal(plan.estimatedEarliest, '2026-12-07T23:03:30.000Z')
  assert.equal(plan.estimatedLatest, '2026-12-08T16:40:30.000Z')
})

test('the daily limit and multi-run settings are enforced and drive the estimate', () => {
  const list = Array.from({ length: 6 }, (_, i) => contact(i))
  const limited = planCampaign(
    input(list, {
      pacing: { ...DEFAULT_PACING, dailyLimit: 4, minDelaySeconds: 60, maxDelaySeconds: 60 }
    }),
    list,
    new Set(),
    start
  )
  // Four sends on Monday, then the remaining two when Tuesday's window opens at 10:00 Regina.
  assert.equal(limited.estimatedEarliest, '2026-12-08T16:01:00.000Z')
  assert.equal(validateCampaign(input(list)).runs, 1)
  assert.equal(validateCampaign(input(list, { runs: 3, runGapHours: 48 })).runGapHours, 48)
  assert.throws(() => validateCampaign(input(list, { runs: 11 })), /Runs/)
  assert.throws(() => validateCampaign(input(list, { runs: 2, runGapHours: 0 })), /Hours between/)
})

test('segment limits, weekend quiet hours and recipient zones govern estimates', () => {
  const list = [contact(0), contact(1)]
  const large = input(list, {
    variants: ['a'.repeat(160)],
    pacing: { ...DEFAULT_PACING, maxSegments: 2 }
  })
  const plan = planCampaign(large, list, new Set(), start)
  assert.equal(plan.segmentCount, 4)
  assert.equal(plan.estimatedEarliest, '2026-12-07T17:00:00.000Z')
  assert.equal(withinHours(Date.parse('2026-12-06T18:00:00Z'), DEFAULT_PACING), false)
  const eastern = [contact(0, { timeZone: 'America/Toronto' })]
  const fridayLate = Date.parse('2026-12-12T01:30:00Z')
  const moved = planCampaign(
    input(eastern, { startsAt: new Date(fridayLate).toISOString() }),
    eastern,
    new Set(),
    fridayLate
  )
  assert.equal(moved.estimatedEarliest, '2026-12-14T16:00:00.000Z')
  assert.throws(
    () =>
      planCampaign(input(list, { footer: 'No unsubscribe instructions' }), list, new Set(), start),
    /STOP/
  )
})
