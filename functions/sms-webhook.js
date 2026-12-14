import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { normalizePhone, SmsError } from './sms-policy.js'

const replies = {
  TICKETS: 'Reunion tickets: https://festivall.ca/reuniontickets',
  MAP: 'Reunion map: https://festivall.ca/reunionmap',
  VOLUNTEER: 'Interested in volunteering at Reunion? Visit https://festivall.ca/reunionapplication',
  HELP: 'Reunion support: https://festivall.ca/reunioncontact. Reply STOP to stop messages.',
  STOP: 'You have been opted out of Reunion SMS. No further outreach will be sent.'
}
const supported = new Set([
  'sms:received',
  'sms:batch:received',
  'mms:downloaded',
  'mms:batch:downloaded',
  'sms:sent',
  'sms:delivered',
  'sms:failed',
  'sms:cancelled',
  'system:ping',
  'app:started'
])

const STOP_ALONE = new Set(['cancel', 'end', 'quit', 'revoke', 'optout', 'opt out', 'remove', 'no more'])
const STOP_LEAD = new Set(['stop', 'stopall', 'unsubscribe', 'unsub', 'optout'])
const STOP_PHRASE =
  /\b(unsubscribe|opt ?out|stop (texting|messaging|sending|contacting)|remove me|take me off|do not (text|contact)|dont (text|contact))\b/

// Opting out errs on the side of honouring the request: any casing, #tags, punctuation and
// short follow-ups ("Stop please!", "#STOP", "opt-out") count. Everyday words like "end" or
// "cancel" only count when sent on their own.
export function isStopRequest(message) {
  if (typeof message !== 'string') return false
  const words = message
    .toLowerCase()
    .replace(/[\u2019']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  if (!words) return false
  const list = words.split(' ')
  if (/#\s*(stop|stopall|unsubscribe|unsub|opt-?out)\b/i.test(message)) return true
  return (
    STOP_ALONE.has(words) ||
    (STOP_LEAD.has(list[0]) && list.length <= 6) ||
    STOP_PHRASE.test(words)
  )
}

export function verifyWebhook(raw, timestamp, signature, key, clock = Date.now()) {
  if (
    !key ||
    !Buffer.isBuffer(raw) ||
    !/^\d{10}$/.test(timestamp || '') ||
    !/^[a-f0-9]{64}$/i.test(signature || '') ||
    Math.abs(clock / 1000 - Number(timestamp)) > 300
  )
    return false
  const expected = createHmac('sha256', key).update(raw).update(timestamp).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

export function webhookEvents(body, deviceId) {
  const envelopes = Array.isArray(body) ? body : [body]
  if (!envelopes.length || envelopes.length > 100) throw new SmsError('Invalid webhook batch.')
  const events = []
  for (const envelope of envelopes) {
    if (!envelope || envelope.deviceId !== deviceId || !supported.has(envelope.event))
      throw new SmsError('Unrecognized gateway or event.')
    const type = envelope.event
    const batch = type === 'sms:batch:received' || type === 'mms:batch:downloaded'
    const mms = type === 'mms:downloaded' || type === 'mms:batch:downloaded'
    const payloads = batch ? envelope.payload?.messages : [envelope.payload]
    if (!Array.isArray(payloads) || !payloads.length || payloads.length > 500)
      throw new SmsError('Invalid event payload.')
    for (const payload of payloads) {
      if (!payload || typeof payload !== 'object') throw new SmsError('Invalid event payload.')
      const incoming = type === 'sms:received' || batch || mms
      const eventType = incoming ? 'sms:received' : type
      // MMS IDs are device-local row numbers, so namespace them away from SMS IDs.
      const rawId = Number.isInteger(payload.messageId) ? String(payload.messageId) : payload.messageId
      const messageId = !incoming
        ? payload.messageId || envelope.id
        : mms && typeof rawId === 'string' && rawId
          ? `mms-${rawId}`
          : mms
            ? null
            : payload.messageId
      if (typeof messageId !== 'string' || !messageId || messageId.length > 100)
        throw new SmsError('Event requires a bounded message/event ID.')
      const sender = incoming
        ? typeof payload.sender === 'string'
          ? payload.sender.trim()
          : typeof payload.phoneNumber === 'string'
            ? payload.phoneNumber.trim()
            : ''
        : ''
      const phone = incoming ? normalizePhone(sender) : null
      // An MMS text lives in `body` and is null for attachment-only messages.
      const text = mms ? (payload.body ?? '') : payload.message
      if (
        incoming &&
        (!sender ||
          sender.length > 60 ||
          typeof text !== 'string' ||
          text.length > 10000 ||
          !Number.isFinite(Date.parse(payload.receivedAt)))
      )
        throw new SmsError('Invalid received SMS.')
      const message = incoming ? text : ''
      const trimmed = message.trim().toUpperCase()
      const keyword = isStopRequest(message)
        ? 'STOP'
        : Object.hasOwn(replies, trimmed)
          ? trimmed
          : ''
      const key = createHash('sha256')
        .update(`${deviceId}\n${eventType}\n${messageId}\n${phone || sender}`)
        .digest('hex')
      events.push({
        key,
        type: eventType,
        deviceId,
        messageId,
        phone,
        sender,
        message,
        keyword,
        replyDraft: phone ? replies[keyword] || '' : '',
        receivedAt: incoming ? payload.receivedAt : new Date().toISOString(),
        recordedAt: new Date().toISOString()
      })
    }
  }
  return events
}

export function createSmsWebhookHandler({
  store,
  signingKey,
  deviceId,
  logError,
  dataReady = () => false
}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST required.' })
    if (!dataReady())
      return res.status(503).json({
        error: 'Shared SMS storage awaits deployed rules/IAM approval; webhook was not persisted.'
      })
    if (typeof signingKey() !== 'string' || signingKey().length < 32 || !deviceId())
      return res.status(503).json({ error: 'SMS webhook receiver has not been configured.' })
    if (!verifyWebhook(req.rawBody, req.get('X-Timestamp'), req.get('X-Signature'), signingKey()))
      return res.status(401).json({ error: 'Invalid webhook signature or timestamp.' })
    if (req.rawBody.length > 1024 * 1024)
      return res.status(413).json({ error: 'Webhook exceeds 1 MiB.' })
    try {
      const events = webhookEvents(req.body, deviceId()).filter(
        (event) => event.type === 'sms:received' && event.keyword === 'STOP'
      )
      for (const event of events) await store.recordWebhook(event)
      return res.json({ ok: true })
    } catch (error) {
      if (error instanceof SmsError) return res.status(error.status).json({ error: error.message })
      logError(error)
      return res.status(500).json({ error: 'Webhook was not fully persisted. Retry safely.' })
    }
  }
}
