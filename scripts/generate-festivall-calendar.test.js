import test from 'node:test'
import assert from 'node:assert/strict'
import ICAL from 'ical.js'
import { buildFestivallCalendar, zonedDate } from './generate-festivall-calendar.js'

test('wall-clock times convert through the event time zone', () => {
  assert.equal(zonedDate('2026-08-23', '12:00 PM', 'America/Vancouver').toISOString(), '2026-08-23T19:00:00.000Z')
  assert.equal(zonedDate('2026-08-23', '12:00 AM', 'America/Vancouver').toISOString(), '2026-08-23T07:00:00.000Z')
})

test('config events are published with full details', () => {
  const calendar = new ICAL.Component(ICAL.parse(buildFestivallCalendar(new Date('2026-12-01T00:00:00Z'))))
  const events = Object.fromEntries(calendar.getAllSubcomponents('vevent')
    .map((e) => [e.getFirstPropertyValue('uid'), e]))

  const reunion = events['reunion-2027@festivall.ca']
  assert.equal(reunion.getFirstPropertyValue('dtstart').toString(), '2027-09-03T18:00:00Z')
  assert.match(reunion.getFirstPropertyValue('description'), /Weekend Pass \$200/)
  assert.match(reunion.getFirstPropertyValue('description'), /Friday Lunch: Cheddar Smokies/)
  assert.ok(reunion.getFirstPropertyValue('location'))

  const bbp = events['bitcoin-block-party-2026@festivall.ca']
  assert.equal(bbp.getFirstPropertyValue('dtstart').toString(), '2026-08-23T19:00:00Z')
  assert.equal(bbp.getFirstPropertyValue('location'), '1055 Dunsmuir St, Vancouver, BC')

  assert.equal(events['reunion-2027-lineup-reveal@festivall.ca'].getFirstPropertyValue('dtstart').toString(), '2027-08-01')
  assert.ok(Object.keys(events).some((uid) => uid.startsWith('stream-')))
  // The Bash date is still T.B.A in its config, so it stays private.
  assert.ok(!events['the-bash-2027@festivall.ca'])
})
