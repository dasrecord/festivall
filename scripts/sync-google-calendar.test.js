import test from 'node:test'
import assert from 'node:assert/strict'
import { extractCalendarFeed, stripTags } from './sync-google-calendar.js'

const calendar = (events) => [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'X-WR-TIMEZONE:America/Regina',
  ...events,
  'END:VCALENDAR',
].join('\r\n')

test('routes #gig and #livestream events and keeps only whitelisted description fields', () => {
  const { shows, livestreams } = extractCalendarFeed(calendar([
    'BEGIN:VEVENT', 'UID:a', 'DTSTART:20261121T030000Z', 'DTEND:20261121T080000Z',
    'SUMMARY:Bokeh On The Plaza #gig #tour', 'LOCATION:Bokeh\\, Saskatoon\\, SK',
    'DESCRIPTION:fee: $500\\nlink: https://example.com/show\\nrole: Headliner', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'DTSTART:20261205T010000Z', 'DTEND:20261205T040000Z',
    'SUMMARY:Next Up: joiboi', 'DESCRIPTION:#livestream', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:c', 'DTSTART:20261206T010000Z', 'DTEND:20261206T040000Z',
    'SUMMARY:Dentist', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:d', 'DTSTART:20261207T010000Z', 'DTEND:20261207T040000Z',
    'SUMMARY:Cancelled #gig', 'STATUS:CANCELLED', 'END:VEVENT',
  ]), new Date('2026-11-01T00:00:00Z'))

  assert.equal(shows.length, 1)
  assert.deepEqual(shows[0], {
    date: '2026-11-20',
    title: 'Bokeh On The Plaza',
    venue: 'Bokeh, Saskatoon, SK',
    time: '21:00 – 02:00',
    days: 1,
    tags: ['tour'],
    uid: 'a',
    link: 'https://example.com/show',
    role: 'Headliner',
  })
  assert.deepEqual(livestreams, [{
    uid: 'b',
    title: 'Next Up: joiboi',
    startsAt: '2026-12-05T01:00:00.000Z',
    durationMinutes: 180,
    timeZone: 'America/Regina',
  }])
})

test('merges several calendars and skips events shared between them', () => {
  const gig = ['BEGIN:VEVENT', 'UID:shared', 'DTSTART:20261121T030000Z', 'DTEND:20261121T080000Z',
    'SUMMARY:Haven Residency #gig', 'END:VEVENT']
  const { shows, livestreams } = extractCalendarFeed([
    calendar([...gig, 'BEGIN:VEVENT', 'UID:s', 'DTSTART:20261219T010000Z', 'DTEND:20261219T040000Z',
      'SUMMARY:Festivall Livestream ft. Kris Jones #livestream', 'END:VEVENT']),
    calendar([...gig, 'BEGIN:VEVENT', 'UID:p', 'DTSTART:20261212T040000Z', 'DTEND:20261212T070000Z',
      'SUMMARY:Bokeh #gig', 'END:VEVENT']),
  ], new Date('2026-11-01T00:00:00Z'))

  assert.deepEqual(shows.map((s) => s.title), ['Haven Residency', 'Bokeh'])
  assert.equal(livestreams[0].title, 'Festivall Livestream ft. Kris Jones')
})

test('a mid-title #livestream reads as a word; other tags are removed', () => {
  assert.equal(stripTags('Festivall #livestream ft. Kidalgo & Holexxa '), 'Festivall Livestream ft. Kidalgo & Holexxa')
  assert.equal(stripTags('Festivall Livestream ft. Kris Jones #livestream'), 'Festivall Livestream ft. Kris Jones')
  assert.equal(stripTags('Haven Residency #gig ft. Kris Jones'), 'Haven Residency ft. Kris Jones')
})

test('multi-day all-day gigs record their length and recurring livestreams expand', () => {
  const { shows, livestreams } = extractCalendarFeed(calendar([
    'BEGIN:VEVENT', 'UID:fest', 'DTSTART;VALUE=DATE:20270903', 'DTEND;VALUE=DATE:20270907',
    'SUMMARY:Reunion Festival #gig', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:weekly', 'DTSTART:20261205T010000Z', 'DTEND:20261205T030000Z',
    'RRULE:FREQ=WEEKLY;COUNT=3', 'SUMMARY:Weekly stream #livestream', 'END:VEVENT',
  ]), new Date('2026-11-01T00:00:00Z'))

  assert.equal(shows[0].days, 4)
  assert.equal(shows[0].time, 'All day')
  assert.deepEqual(livestreams.map((s) => s.startsAt), [
    '2026-12-05T01:00:00.000Z', '2026-12-12T01:00:00.000Z', '2026-12-19T01:00:00.000Z',
  ])
})
