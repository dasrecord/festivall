import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  bashEvent,
  createEventCatalog,
  fetchLivestreams,
  reunionEvent,
  upcoming
} from './sms-events.js'
import {
  createKeywordResponder,
  createRateLimiter,
  createStopLedger,
  defaultCommands,
  parseKeywords
} from './sms-keywords.js'

const phone = '+13065550100'
const inbound = (messageId, message, extra = {}) => ({
  type: 'sms:received',
  messageId,
  phone,
  message,
  keyword: '',
  ...extra
})
const event = (id, start, extra = {}) => ({
  id,
  name: id,
  start: new Date(start),
  when: start.slice(0, 10),
  url: `https://example.test/${id}`,
  ...extra
})

function responder({ catalog, limiter, stopLedger = createStopLedger() } = {}) {
  const sent = []
  const respond = createKeywordResponder({
    commands: defaultCommands(
      catalog || { all: async () => [], livestreams: async () => [] }
    ),
    limiter: limiter || createRateLimiter({}),
    stopLedger,
    send: async (message) => {
      sent.push(message)
      return { outcome: 'accepted' }
    },
    log: () => {},
    logError: () => {}
  })
  return { respond, sent }
}

test('hashtags are parsed case-insensitively and a bare unknown tag counts as tags-only', () => {
  assert.deepEqual(parseKeywords('hey #NextEvent please'), { tags: ['nextevent'], onlyTags: false })
  assert.deepEqual(parseKeywords('  #whatever '), { tags: ['whatever'], onlyTags: true })
  assert.deepEqual(parseKeywords('no tags'), { tags: [], onlyTags: false })
})

test('#nextevent answers the soonest announced event and skips TBA dates', async () => {
  const catalog = {
    all: async () => [
      event('secret', '2027-01-01T00:00:00Z', { tba: true }),
      event('stream', '2027-01-02T00:00:00Z'),
      event('reunion', '2027-09-03T00:00:00Z')
    ]
  }
  const { respond, sent } = responder({ catalog })
  assert.equal(await respond([inbound('m1', 'whats the #nextevent?')]), 1)
  assert.match(sent[0].text, /^Next up: stream/)
  assert.match(sent[0].text, /Then: reunion/)
  assert.doesNotMatch(sent[0].text, /secret/)
  assert.match(sent[0].text, /STOP to opt out/)
})

test('ordinary texts and unknown tags inside sentences get no reply', async () => {
  const { respond, sent } = responder()
  await respond([inbound('m1', 'see you there!'), inbound('m2', 'loved it #blessed')])
  assert.equal(sent.length, 0)
})

test('a tags-only unknown keyword gets the help list', async () => {
  const { respond, sent } = responder()
  await respond([inbound('m1', '#nextevnt')])
  assert.match(sent[0].text, /#nextevent .*#livestream .*#help/)
})

test('gateway retries of the same message are answered once', async () => {
  const { respond, sent } = responder()
  await respond([inbound('m1', '#help')])
  await respond([inbound('m1', '#help')])
  assert.equal(sent.length, 1)
})

test('rate limits apply per number and in total within the window', () => {
  let now = 0
  const limiter = createRateLimiter({ perNumber: 2, total: 3, windowMs: 1000, clock: () => now })
  assert.equal(limiter.allow(phone), true)
  assert.equal(limiter.allow(phone), true)
  assert.equal(limiter.allow(phone), false)
  assert.equal(limiter.allow('+13065550101'), true)
  assert.equal(limiter.allow('+13065550102'), false)
  now = 1000
  assert.equal(limiter.allow(phone), true)
})

test('opted-out senders get a teasing reply without the opt-out footer; ledger stores hashes only', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sms-ledger-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'stopped.json')
  const { respond, sent } = responder({ stopLedger: createStopLedger(file) })
  await respond([inbound('s1', 'STOP', { keyword: 'STOP' })])
  assert.equal(readFileSync(file, 'utf8').includes(phone), false)
  await respond([inbound('m1', '#help')])
  assert.match(sent[0].text, /^Missed us\?/)
  assert.doesNotMatch(sent[0].text, /STOP to opt out/)
  assert.equal(createStopLedger(file).has(phone), true)
})

test('#livestream reports an unavailable schedule instead of claiming none', async () => {
  const { respond, sent } = responder({ catalog: { livestreams: async () => null } })
  await respond([inbound('m1', '#livestream')])
  assert.match(sent[0].text, /unavailable/)
})

test('livestreams are read with an upcoming-date query and malformed rows are dropped', async () => {
  let request
  const events = await fetchLivestreams({
    projectId: 'p',
    apiKey: 'k',
    now: Date.parse('2026-12-14T20:00:00Z'),
    fetcher: async (url, opts) => {
      request = { url, body: JSON.parse(opts.body) }
      return {
        ok: true,
        json: async () => [
          { document: { fields: { title: { stringValue: 'Stream' }, date: { stringValue: '2026-12-19' } } } },
          { document: { fields: { title: { stringValue: 'Bad' }, date: { stringValue: 'soon' } } } },
          { readTime: 'x' }
        ]
      }
    }
  })
  assert.equal(request.body.structuredQuery.where.fieldFilter.value.stringValue, '2026-12-14')
  assert.deepEqual(
    events.map((e) => [e.name, e.when]),
    [['Stream', 'Sat, Dec 19']]
  )
})

test('catalog falls back to the last good livestream list when Firestore fails', async () => {
  let fail = false
  let now = Date.parse('2026-12-14T20:00:00Z')
  const catalog = createEventCatalog({
    projectId: 'p',
    apiKey: 'k',
    cacheMs: 0,
    clock: () => now,
    logError: () => {},
    fetcher: async () => {
      if (fail) throw new Error('offline')
      return {
        ok: true,
        json: async () => [
          { document: { fields: { title: { stringValue: 'S' }, date: { stringValue: '2026-12-19' } } } }
        ]
      }
    }
  })
  assert.equal((await catalog.livestreams()).length, 1)
  fail = true
  assert.equal((await catalog.livestreams()).length, 1)
  now = Date.parse('2026-12-21T20:00:00Z')
  assert.equal((await catalog.livestreams()).length, 0)
})

test('past events drop out and TBA Bash dates are flagged', () => {
  const reunion = reunionEvent()
  assert.equal(upcoming([reunion], reunion.end.getTime() + 1).length, 0)
  const bash = bashEvent({
    name: 'THE BASH',
    year: 2027,
    date: 'T.B.A',
    dateISO: '2027-03-09',
    startDate: new Date('2027-03-09T20:00:00-06:00'),
    endDate: new Date('2027-03-10T02:00:00-06:00')
  })
  assert.equal(bash.tba, true)
  assert.equal(bash.when, 'date TBA')
})
