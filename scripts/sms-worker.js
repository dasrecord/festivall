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

export async function checkGateway(config, fetcher = fetch) {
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
    gatewayStatus: 'online; monitoring only',
    checkedAt: new Date().toISOString(),
    mode: 'monitor-only'
  }
}

export async function runSmsWorker(env = process.env) {
  const config = gatewayConfig(env)
  const client = await new GoogleAuth().getIdTokenClient(env.SMS_WORKER_ENDPOINT)
  async function publish(heartbeat) {
    const response = await client.request({
      url: env.SMS_WORKER_ENDPOINT,
      method: 'POST',
      data: heartbeat,
      timeout: 10000,
      retry: false
    })
    if (response.data?.ok !== true)
      throw new Error('The backend did not confirm the worker heartbeat.')
  }
  let stopping = false
  const stop = () => {
    stopping = true
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  console.log('Reunion SMS worker started in MONITOR-ONLY mode. No SMS will be dispatched.')
  try {
    while (!stopping) {
      let heartbeat
      try {
        heartbeat = await checkGateway(config)
      } catch (error) {
        console.error('Gateway check failed:', error.message)
        heartbeat = {
          reachable: false,
          gatewayStatus: 'offline or authentication failed',
          checkedAt: new Date().toISOString(),
          mode: 'monitor-only'
        }
      }
      // A failed shared-state write is fatal: systemd restarts; never report a healthy stale worker.
      await publish(heartbeat)
      for (let seconds = 0; seconds < 30 && !stopping; seconds++)
        await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    await publish({
      reachable: false,
      gatewayStatus: 'worker stopped',
      checkedAt: new Date().toISOString(),
      mode: 'monitor-only'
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
