#!/usr/bin/env node
/**
 * sync-google-calendar.js
 *
 * Pulls your Google Calendar (secret iCal address) and routes events by hashtag:
 *   #gig        → src/data/shows_calendar.json  (merged into shows.json by parse-show-history.js)
 *   #livestream → src/data/livestreams.generated.js (drives REUNION_FESTIVAL.nextStream)
 *
 * Hashtags can go in the event title or description. Cancelled events are skipped.
 * Optional public details for gigs, one per line in the description:
 *   link: https://...   role: DJ set   with: Other Artist
 * Nothing else from the description is published.
 *
 * Env (Google Calendar → Settings → Integrate calendar → "Secret address in iCal format"):
 *   GOOGLE_CALENDAR_ICS_URL           FESTIVALL calendar
 *   GOOGLE_PERSONAL_CALENDAR_ICS_URL  your default calendar (personal #gig events)
 * Or pass files: --file a.ics --file b.ics
 *
 * Run: npm run calendar:sync
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import ICAL from 'ical.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHOWS_OUTPUT = path.join(ROOT, 'src/data/shows_calendar.json')
const STREAMS_OUTPUT = path.join(ROOT, 'src/data/livestreams.generated.js')
const DEFAULT_TIME_ZONE = 'America/Regina'
const HORIZON_DAYS = 400
const MAX_OCCURRENCES = 1000
const TAG_RE = /#([\w-]+)/g
const PUBLIC_FIELDS = ['link', 'role', 'with']
// FESTIVALL calendar, then your default (personal) calendar.
const CALENDAR_ENV_VARS = ['GOOGLE_CALENDAR_ICS_URL', 'GOOGLE_PERSONAL_CALENDAR_ICS_URL']

export const extractTags = (...texts) => {
  const tags = []
  for (const text of texts) {
    for (const [, tag] of (text || '').matchAll(TAG_RE)) {
      const t = tag.toLowerCase()
      if (!tags.includes(t)) tags.push(t)
    }
  }
  return tags
}

// Mid-title tags that read as a word ("Festivall #livestream ft. X") keep that word.
const TAG_WORDS = { livestream: 'Livestream' }

export const stripTags = (text) => (text || '')
  .replace(/#([\w-]+)(?=\s+\S)/g, (tag, name) => TAG_WORDS[name.toLowerCase()] ?? tag)
  .replace(TAG_RE, '').replace(/\s+/g, ' ').trim()

function localParts(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

function publicFields(description) {
  const fields = {}
  for (const line of (description || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(\w+)\s*:\s*(.+?)\s*$/)
    if (!m) continue
    const key = m[1].toLowerCase()
    if (!PUBLIC_FIELDS.includes(key) || fields[key]) continue
    if (key === 'link' && !/^https:\/\/\S+$/.test(m[2])) continue
    fields[key] = m[2]
  }
  return fields
}

function* occurrences(calendar, horizon) {
  const vevents = calendar.getAllSubcomponents('vevent')
  const exceptions = new Map()
  for (const vevent of vevents) {
    const event = new ICAL.Event(vevent)
    if (!event.isRecurrenceException()) continue
    if (!exceptions.has(event.uid)) exceptions.set(event.uid, [])
    exceptions.get(event.uid).push(vevent)
  }
  for (const vevent of vevents) {
    const event = new ICAL.Event(vevent)
    if (event.isRecurrenceException() || !event.startDate) continue
    if (!event.isRecurring()) {
      yield { uid: event.uid, component: vevent, start: event.startDate, end: event.endDate || event.startDate }
      continue
    }
    for (const exception of exceptions.get(event.uid) || []) event.relateException(exception)
    const iterator = event.iterator()
    for (let i = 0, next; i < MAX_OCCURRENCES && (next = iterator.next()); i++) {
      if (next.toJSDate() > horizon) break
      const details = event.getOccurrenceDetails(next)
      yield {
        uid: `${event.uid}#${next.toString()}`,
        component: details.item.component,
        start: details.startDate,
        end: details.endDate,
      }
    }
  }
}

function* calendarOccurrences(icsTexts, horizon) {
  for (const icsText of [icsTexts].flat()) {
    const calendar = new ICAL.Component(ICAL.parse(icsText))
    for (const vtimezone of calendar.getAllSubcomponents('vtimezone')) {
      ICAL.TimezoneService.register(vtimezone)
    }
    const defaultZone = calendar.getFirstPropertyValue('x-wr-timezone') || DEFAULT_TIME_ZONE
    for (const occurrence of occurrences(calendar, horizon)) yield { ...occurrence, defaultZone }
  }
}

export function extractCalendarFeed(icsTexts, now = new Date()) {
  const horizon = new Date(now.getTime() + HORIZON_DAYS * 86_400_000)
  const shows = []
  const livestreams = []
  const seen = new Set()

  for (const { uid, component, start, end, defaultZone } of calendarOccurrences(icsTexts, horizon)) {
    if (String(component.getFirstPropertyValue('status') || '').toUpperCase() === 'CANCELLED') continue
    // An event shared between calendars appears in both feeds with the same UID.
    if (seen.has(uid)) continue
    seen.add(uid)
    const summary = component.getFirstPropertyValue('summary') || ''
    const description = component.getFirstPropertyValue('description') || ''
    const tags = extractTags(summary, description)
    if (!tags.includes('gig') && !tags.includes('livestream')) continue

    const title = stripTags(summary)
    const location = (component.getFirstPropertyValue('location') || '').trim()
    const zone = start.zone?.tzid
    const timeZone = zone && !['UTC', 'floating'].includes(zone) ? zone : defaultZone

    if (tags.includes('gig')) {
      let date, time, days
      if (start.isDate) {
        date = start.toString()
        days = Math.max(1, dayDiff(date, end.toString()))
        time = 'All day'
      } else {
        const s = localParts(start.toJSDate(), timeZone)
        const e = localParts(end.toJSDate(), timeZone)
        date = s.date
        const durationMs = end.toJSDate() - start.toJSDate()
        days = durationMs < 86_400_000 ? 1 : dayDiff(s.date, e.date) + 1
        time = `${s.time} – ${e.time}`
      }
      const duplicate = shows.some((s) => s.date === date && s.title.toLowerCase() === title.toLowerCase())
      if (!duplicate) shows.push({
        date,
        title,
        venue: location,
        time,
        days,
        tags: tags.filter((t) => t !== 'gig'),
        uid,
        ...publicFields(description),
      })
    }

    if (tags.includes('livestream') && !start.isDate) {
      const startsAt = start.toJSDate()
      livestreams.push({
        uid,
        title,
        startsAt: startsAt.toISOString(),
        durationMinutes: Math.max(1, Math.round((end.toJSDate() - startsAt) / 60_000)),
        timeZone,
      })
    }
  }

  shows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time))
  livestreams.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  return { shows, livestreams }
}

async function main() {
  dotenv.config({ path: path.join(ROOT, '.env') })
  const files = process.argv.flatMap((arg, i) => (process.argv[i - 1] === '--file' ? [arg] : []))
  let icsTexts
  if (files.length) {
    icsTexts = files.map((file) => fs.readFileSync(path.resolve(file), 'utf8'))
  } else {
    const urls = CALENDAR_ENV_VARS.map((name) => process.env[name]).filter(Boolean)
    if (!urls.length) throw new Error(`Set ${CALENDAR_ENV_VARS.join(' and/or ')} in .env, or pass --file <calendar.ics>`)
    icsTexts = await Promise.all(urls.map(async (url, i) => {
      const response = await fetch(url)
      // Never log the URL; it is the calendar's secret.
      if (!response.ok) throw new Error(`Calendar ${i + 1} fetch failed: HTTP ${response.status}`)
      return response.text()
    }))
  }

  const { shows, livestreams } = extractCalendarFeed(icsTexts)
  fs.writeFileSync(SHOWS_OUTPUT, JSON.stringify({
    _comment: 'Generated by scripts/sync-google-calendar.js from #gig events. Do not edit; use shows_manual.json for extras.',
    shows,
  }, null, 2) + '\n')
  fs.writeFileSync(STREAMS_OUTPUT,
    '// Generated by scripts/sync-google-calendar.js from #livestream events. Do not edit.\n' +
    `export const CALENDAR_LIVESTREAMS = ${JSON.stringify(livestreams, null, 2)}\n`)

  console.log(`✓ ${shows.length} #gig events → ${path.relative(ROOT, SHOWS_OUTPUT)}`)
  console.log(`✓ ${livestreams.length} #livestream events → ${path.relative(ROOT, STREAMS_OUTPUT)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
