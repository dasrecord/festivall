import { parsePhoneNumberFromString } from 'libphonenumber-js/max'

export { SMS_ADMIN_UID } from './admin-uids.js'
export const SMS_LIVE_BLOCKERS = [
  'Live sending is disabled on the server. Set SMS_LIVE_SENDING_APPROVED=true and redeploy to enable it.'
]
export const SMS_DAILY_LIMIT_MAX = 500
export const SMS_RATE_TIME_ZONE = 'America/Regina'
export const SMS_MAX_RUNS = 10
export const DEFAULT_PACING = {
  minDelaySeconds: 30,
  maxDelaySeconds: 90,
  maxMessages: 60,
  maxSegments: 120,
  windowMinutes: 60,
  dailyLimit: SMS_DAILY_LIMIT_MAX,
  days: [1, 2, 3, 4, 5],
  startHour: 10,
  endHour: 20,
  timeZone: 'America/Regina'
}

export class SmsError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function text(value, label, max, required = true) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new SmsError(`${label} is required and must be at most ${max} characters.`)
  return value.trim()
}

export function normalizePhone(value, country = 'CA') {
  if (!['CA', 'US'].includes(country))
    throw new SmsError(
      'Select Canada or United States for local numbers; international numbers must start with +.'
    )
  if (typeof value !== 'string' || value.length > 60) return null
  const number = parsePhoneNumberFromString(value.trim(), {
    defaultCountry: country,
    extract: false
  })
  return number?.isValid() && !number.ext ? number.number : null
}

export function validTimeZone(value) {
  if (typeof value !== 'string' || value.length > 80) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value }).format()
    return true
  } catch {
    return false
  }
}

export function validateConsent(input) {
  if (!input || !['unknown', 'express', 'withdrawn'].includes(input.status))
    throw new SmsError('Review consent as unknown, express, or withdrawn.')
  const evidence = text(input.evidence ?? '', 'Consent evidence', 1000, false)
  if (input.status === 'express' && !evidence)
    throw new SmsError('Express consent requires an evidence/source note, not just a phone number.')
  const consentedAt = text(input.consentedAt ?? '', 'Consent date', 40, false)
  if (
    consentedAt &&
    (!Number.isFinite(Date.parse(consentedAt)) || Date.parse(consentedAt) > Date.now())
  )
    throw new SmsError('Consent date must be a valid past date.')
  return { status: input.status, evidence, consentedAt }
}

export function validateContact(input) {
  if (!input || typeof input !== 'object') throw new SmsError('Invalid contact.')
  const phone = normalizePhone(input.phone, input.country ?? 'CA')
  if (!phone) throw new SmsError('Invalid phone number or extension.')
  const name = text(input.name ?? '', 'Name', 160, false)
  const source = text(input.source, 'Source', 100)
  if (
    !Array.isArray(input.tags) ||
    input.tags.length > 20 ||
    input.tags.some((tag) => typeof tag !== 'string' || !tag.trim() || tag.length > 40)
  )
    throw new SmsError('Use up to 20 tags of at most 40 characters each.')
  const timeZone = input.timeZone ?? ''
  if (timeZone && !validTimeZone(timeZone)) throw new SmsError('Invalid contact time zone.')
  return {
    phone,
    name,
    source,
    tags: [...new Set(input.tags.map((tag) => tag.trim()))],
    timeZone,
    consent: validateConsent(input.consent)
  }
}

export function validatePacing(input) {
  if (!input || typeof input !== 'object') throw new SmsError('Pacing settings are required.')
  const ranges = {
    minDelaySeconds: [1, 86400],
    maxDelaySeconds: [1, 86400],
    maxMessages: [1, 500],
    maxSegments: [1, 1000],
    windowMinutes: [1, 1440],
    dailyLimit: [1, SMS_DAILY_LIMIT_MAX],
    startHour: [0, 23],
    endHour: [1, 24]
  }
  for (const [key, [min, max]] of Object.entries(ranges)) {
    if (!Number.isInteger(input[key]) || input[key] < min || input[key] > max)
      throw new SmsError(`${key} must be an integer from ${min} to ${max}.`)
  }
  if (input.maxDelaySeconds < input.minDelaySeconds)
    throw new SmsError('Maximum delay must be at least the minimum delay.')
  if (input.endHour <= input.startHour)
    throw new SmsError(
      'Sending hours must start before they end; overnight sending is not supported.'
    )
  if (
    !Array.isArray(input.days) ||
    !input.days.length ||
    input.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)
  )
    throw new SmsError('Select at least one sending day.')
  if (!validTimeZone(input.timeZone)) throw new SmsError('Select a valid IANA time zone.')
  return Object.fromEntries(
    [...Object.keys(ranges), 'days', 'timeZone'].map((key) => [key, input[key]])
  )
}

const gsmBasic = new Set(
  Array.from(
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
  )
)
const gsmExtended = new Set(Array.from('\f^{}\\[~]|€'))

export function smsSegments(message) {
  let septets = 0
  const widths = []
  for (const char of message) {
    if (gsmBasic.has(char)) {
      septets++
      widths.push(1)
    } else if (gsmExtended.has(char)) {
      septets += 2
      widths.push(2)
    } else
      return {
        encoding: 'Unicode',
        units: message.length,
        segments:
          message.length <= 70
            ? 1
            : packedSegments(
                Array.from(message, (c) => c.length),
                67
              )
      }
  }
  return {
    encoding: 'GSM-7',
    units: septets,
    segments: septets <= 160 ? 1 : packedSegments(widths, 153)
  }
}

function packedSegments(widths, capacity) {
  let segments = 1
  let used = 0
  for (const width of widths) {
    // GSM escape pairs and Unicode surrogate pairs must not be split at a segment boundary.
    if (used + width > capacity) {
      segments++
      used = 0
    }
    used += width
  }
  return segments
}

export function renderMessage(template, contact, footer) {
  const values = {
    name: contact.name || 'friend',
    first_name: contact.name?.trim().split(/\s+/)[0] || 'friend'
  }
  const body = template.replace(/\{([^{}]+)\}/g, (_, key) => {
    if (!(key in values)) throw new SmsError(`Unsupported personalization field: ${key}.`)
    return values[key]
  })
  if (/[{}]/.test(template.replace(/\{[^{}]+\}/g, '')))
    throw new SmsError('Unmatched template braces.')
  return `${body.trim()}\n\n${footer}`
}

export function eligibility(contact, suppressed) {
  if (suppressed || contact.suppressed || contact.consent?.status === 'withdrawn')
    return 'opted-out'
  if (!normalizePhone(contact.phone)) return 'invalid-number'
  if (contact.consent?.status !== 'express' || !contact.consent?.evidence) return 'consent-review'
  return null
}

export function validateCampaign(input) {
  if (!input || typeof input !== 'object') throw new SmsError('Invalid campaign.')
  const title = text(input.title, 'Campaign title', 100)
  if (
    !Array.isArray(input.contactIds) ||
    !input.contactIds.length ||
    input.contactIds.length > 5000 ||
    input.contactIds.some((id) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
  )
    throw new SmsError('Select 1 to 5,000 imported contacts.')
  if (!Array.isArray(input.variants) || !input.variants.length || input.variants.length > 4)
    throw new SmsError('Use one to four message variants.')
  const variants = input.variants.map((v) => text(v, 'Message variant', 1000))
  const footer = text(input.footer, 'Sender identification and STOP footer', 500)
  if (!/\bSTOP\b/i.test(footer)) throw new SmsError('Include STOP instructions in the footer.')
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1 || input.batchSize > 500)
    throw new SmsError('Batch size must be from 1 to 500.')
  const startsAt = text(input.startsAt, 'Start time', 40)
  if (!Number.isFinite(Date.parse(startsAt))) throw new SmsError('Invalid start time.')
  const runs = input.runs ?? 1
  const runGapHours = input.runGapHours ?? 24
  if (!Number.isInteger(runs) || runs < 1 || runs > SMS_MAX_RUNS)
    throw new SmsError(`Runs must be a whole number from 1 to ${SMS_MAX_RUNS}.`)
  if (!Number.isInteger(runGapHours) || runGapHours < 1 || runGapHours > 720)
    throw new SmsError('Hours between runs must be a whole number from 1 to 720.')
  return {
    title,
    contactIds: [...new Set(input.contactIds)],
    variants,
    footer,
    batchSize: input.batchSize,
    startsAt,
    runs,
    runGapHours,
    pacing: validatePacing(input.pacing)
  }
}

function localParts(ms, zone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23'
  }).formatToParts(new Date(ms))
  const weekday = parts.find((p) => p.type === 'weekday')?.value
  return {
    day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday),
    hour: Number(parts.find((p) => p.type === 'hour')?.value)
  }
}

export function withinHours(ms, pacing, zone = pacing.timeZone) {
  const { day, hour } = localParts(ms, zone)
  return pacing.days.includes(day) && hour >= pacing.startHour && hour < pacing.endHour
}

export function estimateTimeline(recipients, pacing, start, delaySeconds) {
  const windowMs = pacing.windowMinutes * 60000
  const history = []
  let time = start
  let head = 0
  let segmentTotal = 0
  const formatters = new Map()
  const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: SMS_RATE_TIME_ZONE })
  const dayCounts = new Map()
  const daySegments = new Map()
  function allowed(ms, zone) {
    if (!formatters.has(zone))
      formatters.set(
        zone,
        new Intl.DateTimeFormat('en-US', {
          timeZone: zone,
          weekday: 'short',
          hour: 'numeric',
          hourCycle: 'h23'
        })
      )
    const parts = formatters.get(zone).formatToParts(new Date(ms))
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(
      parts.find((p) => p.type === 'weekday').value
    )
    const hour = Number(parts.find((p) => p.type === 'hour').value)
    return pacing.days.includes(day) && hour >= pacing.startHour && hour < pacing.endHour
  }
  for (const recipient of recipients) {
    if (recipient.segments > pacing.maxSegments)
      throw new SmsError('A single message exceeds the segment window limit.')
    const deadline = time + 8 * 86400000
    while (time <= deadline) {
      while (head < history.length && history[head].time <= time - windowMs)
        segmentTotal -= history[head++].segments
      if (
        history.length - head >= pacing.maxMessages ||
        segmentTotal + recipient.segments > pacing.maxSegments
      ) {
        time = history[head].time + windowMs
        continue
      }
      const day = dayFormat.format(time)
      if (
        (dayCounts.get(day) || 0) >= pacing.dailyLimit ||
        (daySegments.get(day) || 0) + recipient.segments > SMS_DAILY_LIMIT_MAX
      ) {
        time = Math.floor(time / 60000) * 60000 + 60000
        continue
      }
      if (allowed(time, pacing.timeZone) && allowed(time, recipient.timeZone || pacing.timeZone))
        break
      time = Math.floor(time / 60000) * 60000 + 60000
    }
    if (time > deadline)
      throw new SmsError(
        'No overlapping sending hours for a contact time zone. Review the schedule.'
      )
    history.push({ time, segments: recipient.segments })
    const day = dayFormat.format(time)
    dayCounts.set(day, (dayCounts.get(day) || 0) + 1)
    daySegments.set(day, (daySegments.get(day) || 0) + recipient.segments)
    segmentTotal += recipient.segments
    time += delaySeconds * 1000
  }
  return history.length ? new Date(history[history.length - 1].time).toISOString() : null
}

export function planCampaign(input, contacts, suppressedPhones = new Set(), now = Date.now()) {
  const campaign = validateCampaign(input)
  const byId = new Map(contacts.map((c) => [c.id, c]))
  const seen = new Set()
  const excluded = []
  const recipients = []
  for (const id of campaign.contactIds) {
    const contact = byId.get(id)
    let reason = !contact
      ? 'missing-contact'
      : eligibility(contact, suppressedPhones.has(contact.phone))
    if (!reason && seen.has(contact.phone)) reason = 'duplicate'
    if (reason) {
      excluded.push({ id, reason })
      continue
    }
    seen.add(contact.phone)
    const variantIndex = recipients.length % campaign.variants.length
    const message = renderMessage(campaign.variants[variantIndex], contact, campaign.footer)
    if (message.length > 2000)
      throw new SmsError(
        'A personalized SMS exceeds 2,000 characters. Shorten the variant or footer.'
      )
    const counts = smsSegments(message)
    recipients.push({
      contactId: id,
      phone: contact.phone,
      name: contact.name,
      timeZone: contact.timeZone || campaign.pacing.timeZone,
      message,
      variantIndex,
      ...counts,
      batch: Math.floor(recipients.length / campaign.batchSize) + 1
    })
  }
  const start = Math.max(Date.parse(campaign.startsAt), now)
  return {
    ...campaign,
    recipients,
    excluded,
    selectedCount: campaign.contactIds.length,
    eligibleCount: recipients.length,
    segmentCount: recipients.reduce((n, r) => n + r.segments, 0),
    batchCount: Math.ceil(recipients.length / campaign.batchSize),
    estimatedEarliest: estimateTimeline(
      recipients,
      campaign.pacing,
      start,
      campaign.pacing.minDelaySeconds
    ),
    estimatedLatest: estimateTimeline(
      recipients,
      campaign.pacing,
      start,
      campaign.pacing.maxDelaySeconds
    ),
    estimatedAt: new Date(now).toISOString()
  }
}
