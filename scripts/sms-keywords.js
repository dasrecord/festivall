import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { TWITCH_URL } from './sms-events.js'

const FOOTER = 'Txt #help for options. Reply STOP to opt out.'
const STOPPED_PREFIX = "Missed us? ;) You're still opted out of our blasts, but since you asked:"
const hashPhone = (phone) => createHash('sha256').update(phone).digest('hex')

export function parseKeywords(message) {
  if (typeof message !== 'string') return { tags: [], onlyTags: false }
  const tags = [...new Set([...message.matchAll(/#([a-z][a-z0-9_-]{0,30})/gi)].map((m) => m[1].toLowerCase()))]
  return { tags, onlyTags: tags.length > 0 && !message.replace(/#[a-z][a-z0-9_-]{0,30}/gi, '').trim() }
}

function describe(event) {
  return [event.name, event.when, event.where, event.url].filter(Boolean).join(' | ')
}

// Add a command here to support a new #keyword. `reply` returns the text, or null to stay silent.
export function defaultCommands(catalog) {
  const commands = {
    nextevent: {
      aliases: ['next', 'events'],
      description: 'next event',
      reply: async () => {
        const events = (await catalog.all()).filter((event) => !event.tba)
        if (!events.length) return `No dates announced yet. Watch ${TWITCH_URL} and festivall.ca for news.`
        const [next, ...rest] = events
        const later = rest.slice(0, 2).map((event) => `${event.name} (${event.when})`)
        return [`Next up: ${describe(next)}`, later.length ? `Then: ${later.join('; ')}` : '']
          .filter(Boolean)
          .join('\n')
      }
    },
    livestream: {
      aliases: ['stream', 'live'],
      description: 'livestream schedule',
      reply: async () => {
        const streams = await catalog.livestreams()
        if (streams === null) return `Schedule is unavailable right now. Streams happen at ${TWITCH_URL}`
        if (!streams.length) return `No livestreams scheduled yet. Follow ${TWITCH_URL} for the next one.`
        return `Livestreams:\n${streams
          .slice(0, 3)
          .map((event) => `${event.when}: ${event.name}`)
          .join('\n')}\nWatch: ${TWITCH_URL}`
      }
    },
    help: {
      aliases: ['commands', 'info'],
      description: 'this list',
      reply: async () =>
        `Festivall keywords: ${Object.entries(commands)
          .map(([name, command]) => `#${name} (${command.description})`)
          .join(', ')}`
    }
  }
  return commands
}

export function resolveCommand(commands, tags) {
  for (const tag of tags) {
    for (const [name, command] of Object.entries(commands))
      if (name === tag || command.aliases?.includes(tag)) return name
  }
  return null
}

export function createRateLimiter({ perNumber = 3, total = 30, windowMs = 60 * 60 * 1000, clock = Date.now }) {
  const hits = new Map()
  const all = []
  const prune = (list, now) => {
    while (list.length && now - list[0] >= windowMs) list.shift()
  }
  return {
    allow(phone) {
      const now = clock()
      const key = hashPhone(phone)
      const list = hits.get(key) || []
      prune(list, now)
      prune(all, now)
      if (list.length >= perNumber || all.length >= total) {
        hits.set(key, list)
        return false
      }
      list.push(now)
      all.push(now)
      hits.set(key, list)
      return true
    }
  }
}

// Stores only SHA-256 hashes of numbers that texted STOP to this filter.
export function createStopLedger(file) {
  let hashes = new Set()
  if (file) {
    try {
      hashes = new Set(JSON.parse(readFileSync(file, 'utf8')))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  return {
    has: (phone) => hashes.has(hashPhone(phone)),
    add(phone) {
      const key = hashPhone(phone)
      if (hashes.has(key)) return
      hashes.add(key)
      if (!file) return
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(`${file}.tmp`, JSON.stringify([...hashes]), { mode: 0o600 })
      renameSync(`${file}.tmp`, file)
    }
  }
}

export function createKeywordResponder({
  commands,
  limiter,
  stopLedger,
  send,
  log = console.log,
  logError = console.error
}) {
  const seen = new Set()
  return async function respond(events) {
    let replied = 0
    for (const event of events) {
      if (event.type !== 'sms:received' || !event.phone) continue
      if (event.keyword === 'STOP') {
        stopLedger.add(event.phone)
        continue
      }
      // The gateway retries webhooks; never answer the same inbound message twice.
      if (seen.has(event.messageId)) continue
      const { tags, onlyTags } = parseKeywords(event.message)
      const name = resolveCommand(commands, tags) ?? (onlyTags ? 'help' : null)
      if (!name || !commands[name]) continue
      seen.add(event.messageId)
      if (seen.size > 2000) seen.delete(seen.values().next().value)
      if (!limiter.allow(event.phone)) {
        log(`Keyword #${name} rate limited; no reply sent.`)
        continue
      }
      try {
        const body = await commands[name].reply(event)
        if (!body) continue
        const stopped = stopLedger.has(event.phone)
        const footer = name === 'help' ? 'Reply STOP to opt out.' : FOOTER
        const text = stopped ? `${STOPPED_PREFIX}\n${body}` : `${body}\n${footer}`
        const result = await send({ phone: event.phone, text })
        log(`Keyword #${name} reply ${result.outcome}${stopped ? ' (opted-out sender)' : ''}.`)
        if (result.outcome === 'accepted') replied++
      } catch (error) {
        logError(`Keyword #${name} reply failed:`, error.message)
      }
    }
    return replied
  }
}
