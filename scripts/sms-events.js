import { REUNION_FESTIVAL } from '../src/config/festivalConfig.js'
import { BITCOIN_BLOCK_PARTY } from '../src/config/bitcoinBlockPartyConfig.js'

export const EVENT_TIME_ZONE = 'America/Regina'
const SITE = 'https://festivall.ca'
export const TWITCH_URL = `https://twitch.tv/${REUNION_FESTIVAL.offSeason.twitchChannel}`

const dayFormat = (timeZone) =>
  new Intl.DateTimeFormat('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone })

export function localDate(ms, timeZone = EVENT_TIME_ZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(ms)
}

// Date-only values (YYYY-MM-DD) are formatted at UTC noon so the weekday never shifts.
export function formatDay(isoDate) {
  return dayFormat('UTC').format(new Date(`${isoDate}T12:00:00Z`))
}

function formatRange(start, end) {
  const first = dayFormat(EVENT_TIME_ZONE).format(start)
  if (!end || localDate(start) === localDate(end)) return first
  return `${first} - ${dayFormat(EVENT_TIME_ZONE).format(end)}`
}

const isTba = (value) => typeof value === 'string' && /^\s*t\.?\s*b\.?\s*a\.?\s*$/i.test(value)

export function reunionEvent(config = REUNION_FESTIVAL) {
  return {
    id: 'reunion',
    name: `Reunion Festival ${config.year}`,
    start: config.startDate,
    end: config.mondayDate,
    when: `${formatRange(config.startDate, config.mondayDate)}, ${config.year}`,
    url: `${SITE}/reuniontickets`
  }
}

export function blockPartyEvent(config = BITCOIN_BLOCK_PARTY) {
  return {
    id: 'bbp',
    name: `${config.name} ${config.year}`,
    start: new Date(`${config.dateISO}T00:00:00-08:00`),
    end: new Date(`${config.dateISO}T23:59:59-08:00`),
    when: `${formatDay(config.dateISO)}, ${config.startTime}-${config.endTime}`,
    where: config.city,
    url: `${SITE}/bitcoinblockparty`
  }
}

export function bashEvent(config) {
  return {
    id: 'bash',
    name: `${config.name} ${config.year}`,
    start: config.startDate,
    end: config.endDate,
    tba: isTba(config.date),
    when: isTba(config.date) ? 'date TBA' : `${formatDay(config.dateISO)}, ${config.startTime}`,
    where: config.address?.city,
    url: `${SITE}/bash`
  }
}

// The Bash config lives on main; until it is merged this source simply contributes nothing.
export async function loadBashConfig() {
  try {
    return (await import('../src/config/theBashConfig.js')).THE_BASH
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND') return null
    throw error
  }
}

export function livestreamEvent({ title, date }) {
  return {
    id: 'livestream',
    name: title,
    start: new Date(`${date}T00:00:00-06:00`),
    end: new Date(`${date}T23:59:59-06:00`),
    when: formatDay(date),
    url: TWITCH_URL
  }
}

// Reads the public livestream schedule with the Festivall web API key (no service account).
export async function fetchLivestreams({ projectId, apiKey, now = Date.now(), fetcher = fetch }) {
  if (!projectId || !apiKey) throw new Error('Festivall project ID and web API key are required.')
  const response = await fetcher(
    `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'livestream_intakes' }],
          select: { fields: [{ fieldPath: 'title' }, { fieldPath: 'date' }] },
          where: {
            fieldFilter: {
              field: { fieldPath: 'date' },
              op: 'GREATER_THAN_OR_EQUAL',
              value: { stringValue: localDate(now) }
            }
          },
          orderBy: [{ field: { fieldPath: 'date' }, direction: 'ASCENDING' }],
          limit: 5
        }
      }),
      signal: AbortSignal.timeout(10000),
      redirect: 'error'
    }
  )
  if (!response.ok) throw new Error(`Livestream schedule returned HTTP ${response.status}.`)
  const rows = await response.json()
  return rows
    .map((row) => row.document?.fields)
    .filter((fields) => fields?.title?.stringValue && /^\d{4}-\d{2}-\d{2}$/.test(fields.date?.stringValue))
    .map((fields) => livestreamEvent({ title: fields.title.stringValue, date: fields.date.stringValue }))
}

export function upcoming(events, now = Date.now()) {
  return events
    .filter((event) => event && (event.end || event.start).getTime() >= now)
    .sort((a, b) => a.start - b.start)
}

export function createEventCatalog({
  projectId,
  apiKey,
  fetcher = fetch,
  cacheMs = 5 * 60 * 1000,
  clock = Date.now,
  logError = console.error
}) {
  let cached = null
  async function livestreams() {
    if (cached && clock() - cached.at < cacheMs) return cached.events
    try {
      const events = await fetchLivestreams({ projectId, apiKey, now: clock(), fetcher })
      cached = { at: clock(), events }
      return events
    } catch (error) {
      logError('Livestream schedule unavailable:', error.message)
      return cached?.events ?? null
    }
  }
  return {
    livestreams: async () => {
      const events = await livestreams()
      return events && upcoming(events, clock())
    },
    all: async () => {
      const bash = await loadBashConfig()
      return upcoming(
        [reunionEvent(), blockPartyEvent(), bash && bashEvent(bash), ...((await livestreams()) || [])],
        clock()
      )
    }
  }
}
