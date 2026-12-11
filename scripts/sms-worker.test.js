import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  gatewayConfig,
  gatewayConnectionConfig,
  checkGateway,
  postWorker,
  sendViaGateway,
  dispatchOnce
} from './sms-worker.js'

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

test('worker requests send identity headers and surface backend failures', async () => {
  const client = {
    getRequestHeaders: async (url) => {
      assert.equal(url, env.SMS_WORKER_ENDPOINT)
      const values = { authorization: 'Bearer synthetic-token' }
      return {
        set: (name, value) => (values[name.toLowerCase()] = value),
        get: (name) => values[name.toLowerCase()]
      }
    }
  }
  const data = { action: 'claim' }
  const result = await postWorker(client, env.SMS_WORKER_ENDPOINT, data, async (url, options) => {
    assert.equal(url, env.SMS_WORKER_ENDPOINT)
    assert.equal(options.headers.get('authorization'), 'Bearer synthetic-token')
    assert.equal(options.headers.get('content-type'), 'application/json')
    assert.equal(options.body, JSON.stringify(data))
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return { ok: true, json: async () => ({ reason: 'live-disabled' }) }
  })
  assert.equal(result.reason, 'live-disabled')
  await assert.rejects(
    postWorker(client, env.SMS_WORKER_ENDPOINT, data, async () => ({ ok: false, status: 403 })),
    /HTTP 403/
  )
})

const message = {
  campaignId: 'c',
  recipientId: 'r',
  claimId: 'k',
  phone: '+13065550100',
  text: 'Hi\n\nReply STOP.'
}
test('gateway sends use the local message API and classify outcomes safely', async () => {
  const config = gatewayConfig(env)
  const accepted = await sendViaGateway(config, message, async (url, options) => {
    assert.equal(url, `${env.SMS_GATEWAY_URL}/messages`)
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, config.authorization)
    assert.equal(options.redirect, 'error')
    assert.deepEqual(JSON.parse(options.body), {
      textMessage: { text: message.text },
      phoneNumbers: [message.phone],
      withDeliveryReport: true
    })
    return { ok: true, json: async () => ({ id: 'gw-1', state: 'Pending' }) }
  })
  assert.deepEqual(accepted, { outcome: 'accepted', gatewayMessageId: 'gw-1' })
  const rejected = await sendViaGateway(config, message, async () => ({ ok: false, status: 401 }))
  assert.equal(rejected.outcome, 'rejected')
  for (const response of [
    { ok: false, status: 500 },
    { ok: true, json: async () => ({}) },
    { ok: true, json: async () => ({ id: 12 }) },
    {
      ok: true,
      json: async () => {
        throw new SyntaxError('not JSON')
      }
    }
  ])
    assert.equal((await sendViaGateway(config, message, async () => response)).outcome, 'unknown')
  // A timeout may still have queued the SMS, so it must never be reported as a clean failure.
  const lost = await sendViaGateway(config, message, async () => {
    throw new Error('timeout')
  })
  assert.equal(lost.outcome, 'unknown')
})

test('dispatch sends only what the backend releases and retries the report before giving up', async () => {
  const config = gatewayConfig(env)
  const posts = []
  const idle = await dispatchOnce({
    config,
    post: async (data) => (posts.push(data), { wait: 42, reason: 'pacing' }),
    fetcher: async () => assert.fail('Nothing was released, so nothing may be sent.')
  })
  assert.deepEqual(idle, { sent: false, wait: 42, reason: 'pacing' })

  let reports = 0
  const sent = await dispatchOnce({
    config,
    pause: async () => {},
    fetcher: async () => ({ ok: true, json: async () => ({ id: 'gw-2' }) }),
    post: async (data) => {
      if (data.action === 'claim') return { message }
      if (data.action === 'authorize') return { allowed: true }
      if (++reports < 3) throw new Error('backend unavailable')
      assert.deepEqual(data, {
        action: 'report',
        campaignId: 'c',
        recipientId: 'r',
        claimId: 'k',
        outcome: 'accepted',
        gatewayMessageId: 'gw-2'
      })
      return { ok: true }
    }
  })
  assert.equal(sent.outcome, 'accepted')
  assert.equal(reports, 3)

  await assert.rejects(
    dispatchOnce({
      config,
      pause: async () => {},
      fetcher: async () => ({ ok: true, json: async () => ({}) }),
      post: async (data) => {
        if (data.action === 'claim') return { message }
        if (data.action === 'authorize') return { allowed: true }
        throw new Error('backend unavailable')
      }
    }),
    /backend unavailable/
  )
})

test('dispatch requires final authorization and an explicit report acknowledgement', async () => {
  for (const allowed of [false, undefined]) {
    const action = dispatchOnce({
      config: gatewayConfig(env),
      post: async (data) => (data.action === 'claim' ? { message } : { allowed }),
      fetcher: async () => assert.fail('No authorization means no SMS.')
    })
    if (allowed === false) assert.equal((await action).reason, 'send-blocked')
    else await assert.rejects(action, /did not authorize/)
  }
  let reports = 0
  await assert.rejects(
    dispatchOnce({
      config: gatewayConfig(env),
      pause: async () => {},
      fetcher: async () => ({ ok: true, json: async () => ({ id: 'receipt' }) }),
      post: async (data) => {
        if (data.action === 'claim') return { message }
        if (data.action === 'authorize') return { allowed: true }
        reports++
        return {}
      }
    }),
    /did not confirm/
  )
  assert.equal(reports, 3)
})
