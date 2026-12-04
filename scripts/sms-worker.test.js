import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gatewayConfig, gatewayConnectionConfig, checkGateway } from './sms-worker.js'

const env = {
  SMS_GATEWAY_URL: 'http://100.100.100.100:8080',
  SMS_GATEWAY_USERNAME: 'test',
  SMS_GATEWAY_PASSWORD: 'synthetic-not-a-secret',
  SMS_WORKER_ENDPOINT: 'https://us-central1-synthetic-project.cloudfunctions.net/reunionSmsWorker'
}
test('worker accepts only private Tailscale origins and requires private credentials', () => {
  assert.equal(gatewayConfig(env).origin, env.SMS_GATEWAY_URL)
  assert.equal(
    gatewayConfig({ ...env, SMS_GATEWAY_URL: 'http://phone.tail-test.ts.net:8080' }).origin,
    'http://phone.tail-test.ts.net:8080'
  )
  for (const url of [
    'https://example.com',
    'http://192.168.1.1:8080',
    'http://100.100.100.100:8080/message',
    'http://user:pass@100.100.100.100:8080'
  ])
    assert.throws(() => gatewayConfig({ ...env, SMS_GATEWAY_URL: url }), /Tailscale/)
  assert.throws(() => gatewayConfig({ ...env, SMS_GATEWAY_PASSWORD: '' }), /private worker/)
})
test('worker health checks are authenticated, read-only, bounded and never send SMS', async () => {
  const config = gatewayConfig(env)
  const heartbeat = await checkGateway(config, async (url, options) => {
    assert.equal(url, `${env.SMS_GATEWAY_URL}/`)
    assert.equal(options.headers.Authorization, config.authorization)
    assert.equal(options.method, undefined)
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return { ok: true, json: async () => ({ status: 'ok' }) }
  })

  assert.equal(heartbeat.mode, 'monitor-only')
  assert.equal(heartbeat.reachable, true)
  await assert.rejects(
    checkGateway(config, async () => ({ ok: false, status: 401 })),
    /401/
  )
  await assert.rejects(
    checkGateway(config, async () => ({ ok: true, json: async () => ({ status: 'unexpected' }) })),
    /unexpected/
  )
})

test('standalone connectivity configuration does not require the Firebase worker endpoint', () => {
  const localEnv = { ...env, SMS_WORKER_ENDPOINT: '' }
  assert.equal(gatewayConnectionConfig(localEnv).origin, env.SMS_GATEWAY_URL)
  assert.throws(() => gatewayConfig(localEnv), /SMS_WORKER_ENDPOINT/)
  assert.throws(
    () => gatewayConnectionConfig({ ...localEnv, SMS_GATEWAY_URL: 'http://example.com' }),
    /Tailscale/
  )
  assert.throws(
    () => gatewayConnectionConfig({ ...localEnv, SMS_GATEWAY_URL: 'invalid-private-secret' }),
    (error) => !error.message.includes('invalid-private-secret') && /Tailscale/.test(error.message)
  )
})
