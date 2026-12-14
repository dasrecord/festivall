import { createHmac } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import dotenv from 'dotenv'
import { SmsError } from '../functions/sms-policy.js'
import { verifyWebhook, webhookEvents } from '../functions/sms-webhook.js'
import { gatewayConnectionConfig, sendViaGateway } from './sms-worker.js'
import { createEventCatalog } from './sms-events.js'
import {
  createKeywordResponder,
  createRateLimiter,
  createStopLedger,
  defaultCommands
} from './sms-keywords.js'

const endpoint = 'https://us-central1-festivall-6969.cloudfunctions.net/reunionSmsWebhook'
// MMS downloads include base64 attachments, which are ignored but must be accepted.
const maxBytes = 16 * 1024 * 1024

export function verifiedEvents(raw, timestamp, signature, config) {
  if (!verifyWebhook(raw, timestamp, signature, config.signingKey))
    throw new SmsError('Invalid webhook signature or timestamp.', 401)
  let body
  try {
    body = JSON.parse(raw.toString('utf8'))
  } catch (error) {
    if (error instanceof SyntaxError) throw new SmsError('Invalid webhook JSON.')
    throw error
  }
  return webhookEvents(body, config.deviceId)
}

export async function forwardStopEvents(raw, timestamp, signature, config, fetcher = fetch) {
  return forwardStops(verifiedEvents(raw, timestamp, signature, config), config, fetcher)
}

async function forwardStops(events, config, fetcher) {
  let forwardedCount = 0
  for (const event of events) {
    if (event.type !== 'sms:received' || event.keyword !== 'STOP') continue
    const forwarded = Buffer.from(
      JSON.stringify({
        event: 'sms:received',
        deviceId: config.deviceId,
        payload: {
          messageId: event.messageId,
          sender: event.sender,
          message: 'STOP',
          receivedAt: event.receivedAt
        }
      })
    )
    const forwardedTimestamp = String(Math.floor(Date.now() / 1000))
    const forwardedSignature = createHmac('sha256', config.signingKey)
      .update(forwarded)
      .update(forwardedTimestamp)
      .digest('hex')
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Timestamp': forwardedTimestamp,
        'X-Signature': forwardedSignature
      },
      body: forwarded,
      signal: AbortSignal.timeout(15000),
      redirect: 'error'
    })
    if (!response.ok) throw new Error(`STOP receiver returned HTTP ${response.status}.`)
    forwardedCount++
  }
  return forwardedCount
}

// `respond` (optional) answers #keywords after STOPs are safely forwarded. Its failures never
// fail the webhook, so the gateway does not retry and duplicate a reply.
export function createInboundServer(config, fetcher = fetch, respond = null) {
  return createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || !['/', '/sms-inbound'].includes(req.url))
        throw new SmsError('Not found.', 404)
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > maxBytes) throw new SmsError('Webhook exceeds 16 MiB.', 413)
        chunks.push(chunk)
      }
      const events = verifiedEvents(
        Buffer.concat(chunks),
        req.headers['x-timestamp'],
        req.headers['x-signature'],
        config
      )
      const forwardedCount = await forwardStops(events, config, fetcher)
      if (forwardedCount) console.log(`Saved ${forwardedCount} STOP request(s).`)
      else console.log('Inbound event inspected locally; nothing forwarded.')
      res.writeHead(200).end()
      if (respond)
        respond(events).catch((error) => console.error('Keyword replies failed:', error.message))
    } catch (error) {
      const status = error instanceof SmsError ? error.status : 502
      if (!(error instanceof SmsError)) console.error('STOP forwarding failed:', error.message)
      if (!res.headersSent) res.writeHead(status).end()
    }
  })
}

export function keywordResponder(env = process.env) {
  if (env.SMS_KEYWORD_REPLIES !== 'true') return null
  const gateway = gatewayConnectionConfig(env)
  const positive = (value, fallback) => {
    const number = Number(value || fallback)
    if (!Number.isInteger(number) || number < 1) throw new Error('Keyword rate limits must be positive integers.')
    return number
  }
  return createKeywordResponder({
    commands: defaultCommands(
      createEventCatalog({
        projectId: env.VITE_APP_FESTIVALL_PROJECT_ID,
        apiKey: env.VITE_APP_FESTIVALL_API_KEY
      })
    ),
    limiter: createRateLimiter({
      perNumber: positive(env.SMS_KEYWORD_MAX_PER_NUMBER_HOUR, 3),
      total: positive(env.SMS_KEYWORD_MAX_TOTAL_HOUR, 30)
    }),
    stopLedger: createStopLedger(env.SMS_STOP_LEDGER_FILE),
    send: (message) => sendViaGateway(gateway, message)
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const file of [process.env.SMS_WORKER_ENV_FILE, process.env.FESTIVALL_ENV_FILE]) {
      if (!file) continue
      const result = dotenv.config({ path: file, quiet: true })
      if (result.error) throw result.error
    }
    if (!process.env.SMS_WEBHOOK_SIGNING_KEY_FILE || !process.env.SMS_GATEWAY_DEVICE_ID)
      throw new Error('Signing key file and gateway device ID are required.')
    const signingKey = readFileSync(process.env.SMS_WEBHOOK_SIGNING_KEY_FILE, 'utf8').trim()
    if (signingKey.length < 32) throw new Error('Signing key must contain at least 32 characters.')
    const respond = keywordResponder()
    const server = createInboundServer(
      { signingKey, deviceId: process.env.SMS_GATEWAY_DEVICE_ID },
      fetch,
      respond
    )
    server.on('error', (error) => {
      console.error('Inbound server failed:', error.message)
      process.exitCode = 1
    })
    server.listen(18991, '127.0.0.1', () =>
      console.log(`Private inbound STOP filter started${respond ? ' with #keyword replies' : ''}.`)
    )
  } catch (error) {
    console.error('Inbound server could not start:', error.message)
    process.exitCode = 1
  }
}
