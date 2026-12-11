import process from 'node:process'
import { Buffer } from 'node:buffer'
import { pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { GoogleAuth } from 'google-auth-library'

export function gatewayConnectionConfig(env) {
  if (!env.SMS_GATEWAY_URL)
    throw new Error('SMS_GATEWAY_URL is required; use the phone Tailscale origin.')
  let url
  try {
    url = new URL(env.SMS_GATEWAY_URL)
  } catch {
    throw new Error('SMS_GATEWAY_URL must be a valid private Tailscale origin.')
  }
  const octets = url.hostname.split('.').map(Number)
  const tailscaleIp =
    octets.length === 4 &&
    octets[0] === 100 &&
    octets[1] >= 64 &&
    octets[1] <= 127 &&
    octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  if (
    (!tailscaleIp && !url.hostname.endsWith('.ts.net')) ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    throw new Error(
      'SMS_GATEWAY_URL must be the private Tailscale IP or .ts.net origin, without credentials or paths.'
    )
  if (!env.SMS_GATEWAY_USERNAME || !env.SMS_GATEWAY_PASSWORD)
    throw new Error(
      'Gateway username and password must be supplied through the private worker environment.'
    )
  return {
    origin: url.origin,
    authorization: `Basic ${Buffer.from(`${env.SMS_GATEWAY_USERNAME}:${env.SMS_GATEWAY_PASSWORD}`).toString('base64')}`
  }
}

export function gatewayConfig(env) {
  const config = gatewayConnectionConfig(env)
  if (!env.SMS_WORKER_ENDPOINT)
    throw new Error(
      'SMS_WORKER_ENDPOINT is required; deploy the IAM-private heartbeat function first.'
    )
  const workerUrl = new URL(env.SMS_WORKER_ENDPOINT)
  if (
    workerUrl.protocol !== 'https:' ||
    !workerUrl.hostname.endsWith('.cloudfunctions.net') ||
    workerUrl.pathname !== '/reunionSmsWorker' ||
    workerUrl.username ||
    workerUrl.password ||
    workerUrl.search ||
    workerUrl.hash
  )
    throw new Error(
      'SMS_WORKER_ENDPOINT must be your IAM-private reunionSmsWorker HTTPS function URL.'
    )
  return config
}

export async function checkGateway(config, fetcher = fetch, dispatch = false) {
  // Read-only authenticated endpoint verifies connectivity and credentials. Never enqueue messages.
  const response = await fetcher(`${config.origin}/`, {
    headers: { Authorization: config.authorization },
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  })
  if (!response.ok) throw new Error(`Gateway health check failed (HTTP ${response.status}).`)
  const body = await response.json()
  if (body?.status !== 'ok') throw new Error('Gateway returned an unexpected health response.')
  return {
    reachable: true,
    gatewayStatus: dispatch ? 'online; dispatching' : 'online; monitoring only',
    checkedAt: new Date().toISOString(),
    mode: dispatch ? 'dispatch' : 'monitor-only'
  }
}

export async function postWorker(client, endpoint, data, fetcher = fetch) {
  const headers = await client.getRequestHeaders(endpoint)
  headers.set('Content-Type', 'application/json')
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  })
  if (!response.ok) throw new Error(`Worker backend returned HTTP ${response.status}.`)
  try {
    return await response.json()
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Worker backend returned invalid JSON.')
    throw error
  }
}

// A transport failure is "unknown", not "failed": the phone may already have queued the message,
// so the backend must never resend it automatically.
export async function sendViaGateway(config, message, fetcher = fetch) {
  let response
  try {
    response = await fetcher(`${config.origin}/messages`, {
      method: 'POST',
      headers: { Authorization: config.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        textMessage: { text: message.text },
        phoneNumbers: [message.phone],
        withDeliveryReport: true
      }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error'
    })
  } catch (error) {
    return { outcome: 'unknown', detail: `No response from gateway: ${error.message}` }
  }
  if (!response.ok)
    return {
      outcome: response.status >= 400 && response.status < 500 ? 'rejected' : 'unknown',
      detail: `Gateway HTTP ${response.status}`
    }
  let body
  try {
    body = await response.json()
  } catch (error) {
    return { outcome: 'unknown', detail: `Unreadable gateway receipt: ${error.message}` }
  }
  if (typeof body?.id !== 'string' || !body.id.trim() || body.id.length > 200)
    return { outcome: 'unknown', detail: 'Gateway did not return a valid message receipt.' }
  return { outcome: 'accepted', gatewayMessageId: body.id }
}

export async function dispatchOnce({
  config,
  post,
  fetcher = fetch,
  pause = (ms) => new Promise((r) => setTimeout(r, ms))
}) {
  const claimed = await post({ action: 'claim' })
  if (!claimed?.message) {
    if (!Number.isFinite(claimed?.wait) || claimed.wait < 0 || typeof claimed.reason !== 'string')
      throw new Error('The backend returned an invalid claim response.')
    return { sent: false, wait: claimed.wait, reason: claimed.reason }
  }
  const { campaignId, recipientId, claimId } = claimed.message
  const authorized = await post({ action: 'authorize', campaignId, recipientId, claimId })
  if (authorized?.allowed === false) return { sent: false, wait: 1, reason: 'send-blocked' }
  if (authorized?.allowed !== true) throw new Error('The backend did not authorize the send.')
  const result = await sendViaGateway(config, claimed.message, fetcher)
  // The report is what keeps the backend from treating an accepted send as unknown, so retry it.
  for (let attempt = 1; ; attempt++) {
    try {
      if (
        (await post({ action: 'report', campaignId, recipientId, claimId, ...result }))?.ok !== true
      )
        throw new Error('The backend did not confirm the send report.')
      break
    } catch (error) {
      if (attempt === 3) throw error
      await pause(2000 * attempt)
    }
  }
  return { sent: true, wait: 0, outcome: result.outcome }
}

export async function runSmsWorker(env = process.env) {
  const config = gatewayConfig(env)
  const dispatch = env.SMS_WORKER_DISPATCH === 'true'
  const mode = dispatch ? 'dispatch' : 'monitor-only'
  const client = await new GoogleAuth().getIdTokenClient(env.SMS_WORKER_ENDPOINT)
  async function post(data) {
    return postWorker(client, env.SMS_WORKER_ENDPOINT, data)
  }
  async function publish(heartbeat) {
    if ((await post(heartbeat))?.ok !== true)
      throw new Error('The backend did not confirm the worker heartbeat.')
  }
  let stopping = false
  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log(
    dispatch
      ? 'Reunion SMS worker started in DISPATCH mode. It sends only what the backend releases.'
      : 'Reunion SMS worker started in MONITOR-ONLY mode. No SMS will be dispatched.'
  )
  let reachable = false
  let nextHeartbeat = 0
  let nextClaim = 0
  try {
    while (!stopping) {
      if (Date.now() >= nextHeartbeat) {
        let heartbeat
        try {
          heartbeat = await checkGateway(config, fetch, dispatch)
        } catch (error) {
          console.error('Gateway check failed:', error.message)
          heartbeat = {
            reachable: false,
            gatewayStatus: 'offline or authentication failed',
            checkedAt: new Date().toISOString(),
            mode
          }
        }
        reachable = heartbeat.reachable
        // A failed shared-state write is fatal: systemd restarts; never report a healthy stale worker.
        await publish(heartbeat)
        nextHeartbeat = Date.now() + 30000
      }
      if (dispatch && reachable && Date.now() >= nextClaim) {
        try {
          const result = await dispatchOnce({ config, post })
          if (result.sent) console.log(`Message ${result.outcome}.`)
          nextClaim = Date.now() + Math.min(Math.max(result.wait, 0), 60) * 1000
        } catch (error) {
          console.error('Dispatch failed:', error.message)
          nextClaim = Date.now() + 60000
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    await publish({
      reachable: false,
      gatewayStatus: 'worker stopped',
      checkedAt: new Date().toISOString(),
      mode
    })
  } finally {
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.env.SMS_WORKER_ENV_FILE) {
    const result = dotenv.config({ path: process.env.SMS_WORKER_ENV_FILE, quiet: true })
    if (result.error) throw result.error
  }
  runSmsWorker().catch((error) => {
    console.error('SMS worker stopped:', error.message)
    process.exitCode = 1
  })
}
