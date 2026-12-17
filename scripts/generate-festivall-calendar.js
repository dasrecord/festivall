#!/usr/bin/env node
/**
 * generate-festivall-calendar.js
 *
 * Builds public/calendar/festivall.ics from the event config files so a Google
 * Calendar subscribed to https://festivall.ca/calendar/festivall.ics stays in sync.
 * Runs before every build; edit the configs, not the .ics.
 *
 * Run: npm run calendar:publish
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { REUNION_FESTIVAL } from '../src/config/festivalConfig.js'
import { THE_BASH } from '../src/config/theBashConfig.js'
import { BITCOIN_BLOCK_PARTY } from '../src/config/bitcoinBlockPartyConfig.js'
import { escapeText, formatStamp, serializeCalendar } from '../src/utils/ics.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = path.join(ROOT, 'public/calendar/festivall.ics')
const SITE = 'https://festivall.ca'

function zoneOffsetMs(date, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(date).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - date.getTime()
}

// Wall-clock time in a zone ('2026-08-23', '12:00 PM') → Date
export function zonedDate(dateISO, clock, timeZone) {
  const [, h, m, ampm] = clock.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i)
  let hour = Number(h)
  if (ampm) hour = (hour % 12) + (ampm.toUpperCase() === 'PM' ? 12 : 0)
  const guess = new Date(`${dateISO}T${String(hour).padStart(2, '0')}:${m}:00Z`)
  return new Date(guess.getTime() - zoneOffsetMs(guess, timeZone))
}

const dateIn = (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(date)
const localDate = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const longDate = (date, timeZone) => new Intl.DateTimeFormat('en-CA', {
  timeZone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
}).format(date)
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const isTba = (value) => /^t\.?\s*b\.?\s*a\.?$/i.test(String(value || '').trim())

function vevent(e, now) {
  const lines = ['BEGIN:VEVENT', `UID:${e.uid}@festivall.ca`, `DTSTAMP:${formatStamp(now)}`]
  if (e.allDay) {
    lines.push(`DTSTART;VALUE=DATE:${e.start.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${e.end.replace(/-/g, '')}`)
  } else {
    lines.push(`DTSTART:${formatStamp(e.start)}`, `DTEND:${formatStamp(e.end)}`)
  }
  lines.push(`SUMMARY:${escapeText(e.summary)}`)
  if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description.join('\n').trim())}`)
  if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`)
  if (e.url) lines.push(`URL:${e.url}`)
  if (e.organizer) lines.push(`ORGANIZER;CN=${escapeText(e.organizer.name)}:mailto:${e.organizer.email}`)
  if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(',')}`)
  lines.push(`STATUS:${e.status || 'CONFIRMED'}`, `TRANSP:${e.allDay ? 'TRANSPARENT' : 'OPAQUE'}`, 'END:VEVENT')
  return lines
}

function reunionEvents() {
  const R = REUNION_FESTIVAL
  const tz = R.timeZone
  const p = R.pricing
  const name = `Reunion Festival ${R.year}`
  const base = `reunion-${R.year}`
  const categories = ['Festivall', 'Reunion Festival']
  const keyDate = [...categories, 'Key date']
  const setup = R.volunteerShiftParams.setupcrew
  const cleanup = R.volunteerShiftParams.cleanupcrew
  const [[sm, sd, em, ed]] = setup.days

  return [
    {
      uid: base,
      start: R.fridayDate,
      end: R.mondayDate,
      summary: name,
      location: R.location,
      url: `${SITE}/reuniontickets`,
      categories,
      description: [
        `${name} · ${R.dateRangeLabel}, ${R.year}`,
        '',
        'TICKETS',
        `Weekend Pass $${p.weekendPass} · Day Pass $${p.dayPass} · Meal Package $${p.mealPackage}`,
        `Day Pass days: ${R.dayPassOptions.map((o) => o.label).join(' / ')}`,
        `Tickets: ${SITE}/reuniontickets`,
        '',
        'AGES',
        ...Object.entries(R.ages).map(([who, rule]) => `${sentence(who)}: ${rule}`),
        '',
        `Front Gate closes nightly at ${R.gateCloseTime}.`,
        '',
        'MEALS (with Meal Package)',
        ...R.meals.map((m) => `${m.label}: ${m.menu.join(', ')}`),
        '',
        `Lineup (revealed ${longDate(R.lineupRevealDate, tz)}): ${SITE}/reunionlineup`,
        `Location & directions: ${SITE}/reunionlocation`,
        `Amenities: ${SITE}/reunionamenities`,
        `FAQ: ${SITE}/reunionfaq`,
        `Contact: ${SITE}/reunioncontact`,
      ],
    },
    {
      uid: `${base}-artist-applications-open`,
      allDay: true,
      start: dateIn(R.applicationPhases.artistApplicationsOpen, tz),
      end: addDays(dateIn(R.applicationPhases.artistApplicationsOpen, tz), 1),
      summary: `${name}: applications open`,
      url: `${SITE}/reunionapplication`,
      categories: keyDate,
      description: [
        `Applications for ${name} are open.`,
        `Artist applications close ${longDate(R.applicationPhases.artistApplicationsClose, tz)}.`,
        `Vendor applications close ${longDate(R.applicationPhases.vendorApplicationsClose, tz)}.`,
        `Apply: ${SITE}/reunionapplication`,
      ],
    },
    {
      uid: `${base}-artist-applications-close`,
      allDay: true,
      start: dateIn(R.applicationPhases.artistApplicationsClose, tz),
      end: addDays(dateIn(R.applicationPhases.artistApplicationsClose, tz), 1),
      summary: `${name}: artist applications close`,
      url: `${SITE}/reunionapplication`,
      categories: keyDate,
      description: [`Last day to apply as an artist for ${name}.`, `Apply: ${SITE}/reunionapplication`],
    },
    {
      uid: `${base}-vendor-applications-close`,
      allDay: true,
      start: dateIn(R.applicationPhases.vendorApplicationsClose, tz),
      end: addDays(dateIn(R.applicationPhases.vendorApplicationsClose, tz), 1),
      summary: `${name}: vendor applications close`,
      url: `${SITE}/reunionapplication`,
      categories: keyDate,
      description: [
        `Last day to apply as a vendor for ${name}.`,
        `Vendor responsibilities: ${SITE}/reunion-vendor-responsibilities`,
        `Apply: ${SITE}/reunionapplication`,
      ],
    },
    {
      uid: `${base}-lineup-reveal`,
      allDay: true,
      start: localDate(R.lineupRevealDate),
      end: addDays(localDate(R.lineupRevealDate), 1),
      summary: `${name}: lineup reveal`,
      url: `${SITE}/reunionlineup`,
      categories: keyDate,
      description: [`The ${name} lineup goes live.`, `Lineup: ${SITE}/reunionlineup`, `Genre map: ${SITE}/reuniongenremap`],
    },
    {
      uid: `${base}-setup-crew`,
      allDay: true,
      start: `${R.year}-${String(sm).padStart(2, '0')}-${String(sd).padStart(2, '0')}`,
      end: addDays(`${R.year}-${String(em).padStart(2, '0')}-${String(ed).padStart(2, '0')}`, 1),
      summary: `${name}: ${setup.label}`,
      location: R.location,
      url: `${SITE}/reunionsetupcrew`,
      categories: [...keyDate, 'Volunteer'],
      description: [
        `${setup.label}: ${setup.minimumLabel}.`,
        `Shifts ${setup.shift[0]}–${setup.shift[1]}.`,
        `Responsibilities: ${SITE}/reunionsetupcrew`,
        `Volunteer sign-up: ${SITE}/reunion-volunteer-signup`,
      ],
    },
    {
      uid: `${base}-cleanup-crew`,
      allDay: true,
      start: `${R.year}-${String(cleanup.day[0]).padStart(2, '0')}-${String(cleanup.day[1]).padStart(2, '0')}`,
      end: addDays(`${R.year}-${String(cleanup.day[0]).padStart(2, '0')}-${String(cleanup.day[1]).padStart(2, '0')}`, 1),
      summary: `${name}: ${cleanup.label}`,
      location: R.location,
      url: `${SITE}/reunioncleanupcrew`,
      categories: [...keyDate, 'Volunteer'],
      description: [
        `${cleanup.label}: ${cleanup.minimumLabel}.`,
        `Shift ${cleanup.shift[0]}–${cleanup.shift[1]}.`,
        `Responsibilities: ${SITE}/reunioncleanupcrew`,
        `Volunteer sign-up: ${SITE}/reunion-volunteer-signup`,
      ],
    },
  ]
}

function bashEvents() {
  const B = THE_BASH
  // Date stays private until the config's public `date` is set.
  if (isTba(B.date)) return []
  const tz = REUNION_FESTIVAL.timeZone
  const p = B.pricing
  const ladder = B.priceLadder.map((step) => {
    if (!step.endsAt) return `${step.label} $${step.price}`
    const last = longDate(new Date(Date.parse(step.endsAt) - 1), tz)
    const cap = step.maxTickets ? ` or first ${step.maxTickets} tickets` : ''
    return `${step.label} $${step.price} (until ${last}${cap})`
  })
  return [{
    uid: `the-bash-${B.year}`,
    start: B.startDate,
    end: B.endDate,
    summary: `${B.name} ${B.year} ${B.tagline}`,
    location: B.directionsQuery,
    url: `${SITE}/bash/tickets`,
    categories: ['Festivall', 'The Bash'],
    description: [
      `${B.name} ${B.year} ${B.tagline}`,
      `${B.startTime} – ${B.endTime} · ${B.minimumAge}+ · Capacity ${B.capacity}`,
      '',
      'TICKETS',
      `${ladder.join(' · ')} · Door $${p.door}`,
      `Reunion ${B.reunionDiscountSource.collection.split('_')[1]} participants: ${p.reunionDiscountPercent}% off with your Festivall ID code`,
      `Drinks $${p.drinkPrice} each (up to ${p.maxDrinksPerOrder}, prepaid with your ticket)`,
      `Refunds until ${B.tickets.refundCutoffDays} days before${B.tickets.transferable ? ' · Tickets are transferable' : ''}`,
      `Tickets: ${SITE}/bash/tickets`,
      '',
      `Venue: ${B.directionsQuery}`,
      `Google Maps: ${B.googleMapsUrl}`,
      `Apple Maps: ${B.appleMapsUrl}`,
      `Info: ${SITE}/bash`,
    ],
  }]
}

function bitcoinBlockPartyEvents() {
  const E = BITCOIN_BLOCK_PARTY
  const tz = 'America/Vancouver'
  const street = E.venue.split(',')[0].trim()
  return [{
    uid: `bitcoin-block-party-${E.year}`,
    start: zonedDate(E.dateISO, E.startTime, tz),
    end: zonedDate(E.dateISO, E.endTime, tz),
    summary: E.splash.title,
    location: `${street}, ${E.city}`,
    url: `${SITE}/bitcoinblockparty`,
    organizer: { name: E.name, email: E.contactEmail },
    categories: ['Festivall', 'Bitcoin Block Party'],
    description: [
      `${E.splash.title} · ${E.splash.eyebrow}`,
      `${E.date} · ${E.startTime} – ${E.endTime}`,
      '',
      `Featuring: ${E.features.join(', ')}`,
      '',
      `Info & schedule: ${SITE}/bitcoinblockparty`,
      `Site map: ${SITE}/bitcoinblockpartymap`,
      `Sponsor: ${SITE}/bitcoinblockparty/sponsor`,
      `Vendor: ${SITE}/bitcoinblockparty/vendor`,
      `Volunteer: ${SITE}/bitcoinblockparty/volunteer`,
      `Past years: ${SITE}/bitcoinblockparty/archive`,
      `Contact: ${E.contactEmail}`,
    ],
  }]
}

function livestreamEvents() {
  const channel = REUNION_FESTIVAL.offSeason.twitchChannel
  const twitchUrl = `https://www.twitch.tv/${encodeURIComponent(channel)}`
  const streams = REUNION_FESTIVAL.livestreams.length ? REUNION_FESTIVAL.livestreams : [REUNION_FESTIVAL.nextStream]
  return streams.map((s) => ({
    uid: `stream-${formatStamp(s.startsAt)}-${encodeURIComponent(channel)}`,
    start: s.startsAt,
    end: new Date(s.startsAt.getTime() + s.durationMinutes * 60_000),
    summary: `${s.title} · Festivall Livestream`,
    location: twitchUrl,
    url: twitchUrl,
    categories: ['Festivall', 'Livestream'],
    description: [
      `${s.title}`,
      `${longDate(s.startsAt, s.timeZone)} · ${s.durationMinutes / 60} hours`,
      `Watch live: ${twitchUrl}`,
    ],
  }))
}

export function buildFestivallCalendar(now = new Date()) {
  const events = [...reunionEvents(), ...bashEvents(), ...bitcoinBlockPartyEvents(), ...livestreamEvents()]
  return serializeCalendar([
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Festivall//Festivall Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Festivall',
    'X-WR-CALDESC:Festivall events\\, key dates and livestreams',
    `X-WR-TIMEZONE:${REUNION_FESTIVAL.timeZone}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
    ...events.flatMap((e) => vevent(e, now)),
    'END:VCALENDAR',
  ])
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true })
  fs.writeFileSync(OUTPUT, buildFestivallCalendar())
  console.log(`✓ Wrote ${path.relative(ROOT, OUTPUT)}`)
}
