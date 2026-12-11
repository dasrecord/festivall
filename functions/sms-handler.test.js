import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSmsHandler, createSmsHeartbeatHandler } from './sms-handler.js'
import { SMS_ADMIN_UID, DEFAULT_PACING } from './sms-policy.js'
import { reunionSmsWorker } from './index.js'

const id = '12345678-1234-4234-8234-123456789abc'
const current = Date.now()
const input = {
  title: 'Test',
  contactIds: ['a'.repeat(64)],
  variants: ['Hi {name}'],
  footer: 'Reunion. Reply STOP.',
  pacing: DEFAULT_PACING,
  batchSize: 25,
  startsAt: new Date(current).toISOString()
}
test('worker deployment grants invocation only to the gateway identity', () => {
  assert.deepEqual(reunionSmsWorker.__endpoint.httpsTrigger.invoker, [
    'sms-gateway@festivall-6969.iam.gserviceaccount.com'
  ])
})
test('shared data and worker storage fail closed until deployment approval', async () => {
  const response = {
    code: 200,
    set() {},
    status(code) {
      this.code = code
      return this
    },
    json(data) {
      this.body = data
      return this
    }
  }
  const handler = createSmsHandler({
    store: {},
    verifyToken: async () => ({ uid: SMS_ADMIN_UID }),
    logError: () => assert.fail('No storage calls should occur before approval.')
  })
  await handler(
    { path: '/api/reunion-sms/contacts', method: 'GET', get: () => 'Bearer synthetic' },
    response
  )
  assert.equal(response.code, 503)
  assert.match(response.body.error, /SMS_DATA_ACCESS_APPROVED/)
  const worker = createSmsHeartbeatHandler({
    store: {},
    logError: () => assert.fail('No worker writes before approval.')
  })
  await worker({ method: 'POST', body: {} }, response)
  assert.equal(response.code, 503)
})
test('private worker handler accepts only monitor status and persists server-side heartbeat data', async () => {
  const calls = []
  const handler = createSmsHeartbeatHandler({
    dataReady: () => true,
    store: { heartbeat: async (data) => calls.push(data) },
    logError: () => assert.fail('Unexpected persistence error')
  })
  const response = {
    code: 200,
    set() {},
    status(code) {
      this.code = code
      return this
    },
    json(data) {
      this.body = data
      return this
    }
  }
  await handler(
    {
      method: 'POST',
      body: { reachable: true, mode: 'live', gatewayStatus: 'online; monitoring only' }
    },
    response
  )
  assert.equal(response.code, 400)
  assert.equal(calls.length, 0)
  response.code = 200
  await handler(
    {
      method: 'POST',
      body: {
        reachable: true,
        mode: 'monitor-only',
        gatewayStatus: 'online; monitoring only',
        extra: 'ignored'
      }
    },
    response
  )
  assert.equal(response.code, 200)
  assert.deepEqual(calls[0], {
    reachable: true,
    mode: 'monitor-only',
    gatewayStatus: 'online; monitoring only'
  })
})
function harness(live = false) {
  const calls = []
  const logs = []
  const store = Object.fromEntries(
    [
      'summary',
      'control',
      'listContacts',
      'firebaseCandidates',
      'importChunk',
      'plan',
      'createDryRun',
      'campaignDetails',
      'campaignAction',
      'emergencyPause',
      'clearEmergencyPause',
      'launch',
      'suppress',
      'reviewConsent',
      'reviewInbox'
    ].map((name) => [
      name,
      async (...args) => {
        calls.push([name, ...args])
        return name === 'summary' ? { campaigns: [], inbox: [] } : { ok: true }
      }
    ])
  )
  const handler = createSmsHandler({
    dataReady: () => true,
    liveReady: () => live,
    store,
    clock: () => current,
    logError: (e) => logs.push(e),
    verifyToken: async (token) => {
      if (token === 'expired')
        throw Object.assign(new Error('Expired'), { code: 'auth/id-token-expired' })
      if (token === 'failed') throw new Error('Auth service unavailable')
      return {
        uid: token === 'stale' ? SMS_ADMIN_UID : token,
        auth_time: current / 1000 - (token === 'stale' ? 601 : 0)
      }
    }
  })
  async function request(path = '', method = 'GET', body, token = SMS_ADMIN_UID) {
    const res = {
      code: 200,
      headers: {},
      set(k, v) {
        this.headers[k] = v
        return this
      },
      status(code) {
        this.code = code
        return this
      },
      json(body) {
        this.body = body
        return this
      }
    }
    const [pathname, query] = path.split('?')
    await handler(
      {
        path: '/api/reunion-sms' + pathname,
        query: Object.fromEntries(new URLSearchParams(query)),
        method,
        body,
        get: () => (token ? `Bearer ${token}` : '')
      },
      res
    )
    return res
  }
  return { request, calls, logs }
}
test('all shared data requires the one authorized UID and tokens are verified', async () => {
  const { request, calls, logs } = harness()
  assert.equal((await request('', 'GET', undefined, '')).code, 401)
  assert.equal((await request('', 'GET', undefined, 'NRgqKErfmyOB8y5Xc6CNtL4Fcou2')).code, 403)
  assert.equal((await request('', 'GET', undefined, 'expired')).code, 401)
  assert.equal((await request('', 'GET', undefined, 'failed')).code, 500)
  assert.equal(logs.length, 1)
  assert.equal(calls.length, 0)
  const allowed = await request()
  assert.equal(allowed.body.liveEnabled, false)
  assert.equal(allowed.headers['Cache-Control'], 'no-store')
})
test('dry runs require recent sign-in, explicit review and an explicit dry-run mode', async () => {
  const { request, calls } = harness()
  const body = { ...input, id, mode: 'dry-run', reviewed: true, previewFingerprint: 'f'.repeat(64) }
  assert.equal((await request('/campaigns', 'POST', body, 'stale')).code, 428)
  assert.equal((await request('/campaigns', 'POST', { ...body, reviewed: false })).code, 400)
  assert.equal((await request('/campaigns', 'POST', { ...body, mode: 'live' })).code, 409)
  assert.equal((await request('/campaigns', 'POST', body)).code, 201)
  assert.equal(calls.filter((c) => c[0] === 'createDryRun').length, 1)
})
test('live launch is blocked server-side unless live sending is approved, including crafted requests', async () => {
  const { request, calls } = harness()
  const response = await request(`/campaigns/${id}`, 'POST', { action: 'launch', reviewed: true })
  assert.equal(response.code, 409)
  assert.match(response.body.error, /SMS_LIVE_SENDING_APPROVED/)
  assert.equal(calls.length, 0)
})
test('approved launch needs recent sign-in and review; clearing the emergency pause does too', async () => {
  const { request, calls } = harness(true)
  const launch = (body, token) => request(`/campaigns/${id}`, 'POST', body, token)
  assert.equal((await launch({ action: 'launch', reviewed: true }, 'stale')).code, 428)
  assert.equal((await launch({ action: 'launch', reviewed: false })).code, 400)
  assert.equal((await launch({ action: 'launch', reviewed: true })).code, 200)
  assert.deepEqual(calls.at(-1), ['launch', id, SMS_ADMIN_UID])
  assert.equal((await request('/emergency-pause', 'POST', { clear: true }, 'stale')).code, 428)
  assert.equal(calls.filter((c) => c[0] === 'clearEmergencyPause').length, 0)
  assert.equal(
    (await request('/emergency-pause', 'POST', { clear: true, reviewed: true })).code,
    200
  )
  assert.equal(calls.at(-1)[0], 'clearEmergencyPause')
  assert.equal((await request('')).body.liveEnabled, true)
})
test('worker claim and report actions are inert until live sending is approved and validate reports', async () => {
  const calls = []
  const store = {
    claim: async () => (calls.push('claim'), { message: { phone: '+13065550100' } }),
    report: async (data) => (calls.push(data), { ok: true })
  }
  const send = async (live, body) => {
    const res = {
      code: 200,
      set() {},
      status(code) {
        this.code = code
        return this
      },
      json(data) {
        this.body = data
        return this
      }
    }
    await createSmsHeartbeatHandler({
      dataReady: () => true,
      liveReady: () => live,
      store,
      logError: (error) => assert.fail(error.message)
    })({ method: 'POST', body }, res)
    return res
  }
  assert.deepEqual((await send(false, { action: 'claim' })).body, {
    wait: 60,
    reason: 'live-disabled'
  })
  assert.equal((await send(false, { action: 'report' })).code, 400)
  assert.equal(
    (await send(false, { reachable: true, mode: 'dispatch', gatewayStatus: 'online; dispatching' }))
      .code,
    400
  )
  assert.equal(calls.length, 0)
  assert.ok((await send(true, { action: 'claim' })).body.message)
  const report = {
    action: 'report',
    campaignId: id,
    recipientId: 'a'.repeat(64),
    claimId: id,
    outcome: 'accepted',
    gatewayMessageId: 'x'.repeat(500)
  }
  assert.equal((await send(true, { ...report, outcome: 'delivered' })).code, 400)
  assert.equal((await send(true, { ...report, recipientId: 'short' })).code, 400)
  assert.equal((await send(true, report)).code, 200)
  assert.equal(calls.at(-1).gatewayMessageId.length, 200)
})
test('pause and suppression remain available without recent reauthentication; resume does not', async () => {
  const { request, calls } = harness()
  assert.equal((await request('/emergency-pause', 'POST', {}, 'stale')).code, 200)
  assert.equal((await request(`/campaigns/${id}`, 'POST', { action: 'pause' }, 'stale')).code, 200)
  assert.equal(
    (await request(`/campaigns/${id}`, 'POST', { action: 'resume', reviewed: true }, 'stale')).code,
    428
  )
  assert.equal(
    (
      await request(
        '/suppressions',
        'POST',
        { phone: '3065550100', reason: 'Recipient request' },
        'stale'
      )
    ).code,
    200
  )
  assert.equal(calls.find((c) => c[0] === 'suppress')[1], '+13065550100')
})
test('imports require reviewed bounded rows and explicit evidence; source paths are allowlisted', async () => {
  const { request, calls } = harness()
  const row = {
    row: 1,
    name: 'Test',
    phone: '3065550100',
    source: 'Synthetic',
    tags: [],
    consent: { status: 'express', evidence: 'Synthetic consent' }
  }
  assert.equal(
    (await request('/imports', 'POST', { importId: id, chunk: 0, reviewed: true, rows: [row] }))
      .code,
    200
  )
  assert.equal(
    (
      await request('/imports', 'POST', {
        importId: id,
        chunk: 0,
        reviewed: true,
        rows: [row, row]
      })
    ).code,
    400
  )
  assert.equal(
    (
      await request('/imports', 'POST', {
        importId: id,
        chunk: 0,
        reviewed: true,
        rows: [{ ...row, consent: { status: 'express' } }]
      })
    ).code,
    400
  )
  assert.equal(
    (await request('/firebase-source', 'POST', { source: 'sms_desk/private' })).code,
    400
  )
  assert.equal(
    (await request('/firebase-source', 'POST', { source: 'participants_2027' })).code,
    200
  )
  assert.equal(calls.filter((c) => c[0] === 'importChunk').length, 1)
})
test('invalid routes and pagination cursors are rejected explicitly', async () => {
  const { request } = harness()
  assert.equal((await request('/contacts?cursor=bad')).code, 400)
  assert.equal((await request('/unknown')).code, 404)
  assert.equal((await request(`/campaigns/${id}`, 'POST', { action: 'skip-limits' })).code, 400)
})
