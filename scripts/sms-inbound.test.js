import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createInboundServer, forwardStopEvents } from './sms-inbound.js'
import { verifyWebhook } from '../functions/sms-webhook.js'

const config = { deviceId: 'test-device', signingKey: 'synthetic-signing-key-for-tests-only-123' }

function signed(messages) {
  const raw = Buffer.from(
    JSON.stringify({
      event: 'sms:batch:received',
      deviceId: config.deviceId,
      payload: { messages }
    })
  )
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', config.signingKey).update(raw).update(timestamp).digest('hex')
  return { raw, timestamp, signature }
}

function message(id, text) {
  return {
    messageId: id,
    sender: '+13065550100',
    message: text,
    receivedAt: '2026-12-01T20:00:00Z'
  }
}

test('only normalized STOP information is forwarded from a mixed batch', async () => {
  const input = signed([message('private', 'Private text'), message('stop', 'unsubscribe')])
  const calls = []
  await forwardStopEvents(input.raw, input.timestamp, input.signature, config, async (url, opts) => {
    calls.push({ url, opts })
    return { ok: true }
  })
  assert.equal(calls.length, 1)
  const { opts } = calls[0]
  assert.equal(
    verifyWebhook(opts.body, opts.headers['X-Timestamp'], opts.headers['X-Signature'], config.signingKey),
    true
  )
  const forwarded = JSON.parse(opts.body)
  assert.equal(forwarded.payload.message, 'STOP')
  assert.equal(forwarded.payload.messageId, 'stop')
  assert.equal(opts.body.includes(Buffer.from('Private text')), false)
  assert.equal(opts.body.includes(Buffer.from('unsubscribe')), false)
})

test('other texts never leave Linux and unsigned requests are rejected', async () => {
  const input = signed([message('private', 'Private text')])
  const fetcher = async () => assert.fail('Non-STOP messages must not be forwarded.')
  await forwardStopEvents(input.raw, input.timestamp, input.signature, config, fetcher)
  await assert.rejects(forwardStopEvents(input.raw, input.timestamp, 'bad', config, fetcher), /signature/)
})

test('forwarding failures are surfaced so the phone can retry STOP', async () => {
  const input = signed([message('stop', 'STOP')])
  await assert.rejects(
    forwardStopEvents(input.raw, input.timestamp, input.signature, config, async () => ({
      ok: false,
      status: 503
    })),
    /503/
  )
})

test('HTTP receiver acknowledges private messages and requests retry when STOP forwarding fails', async (t) => {
  const server = createInboundServer(config, async () => ({ ok: false, status: 503 }))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  const address = server.address()
  const url = `http://127.0.0.1:${address.port}/sms-inbound`
  async function send(input) {
    return fetch(url, {
      method: 'POST',
      headers: { 'X-Timestamp': input.timestamp, 'X-Signature': input.signature },
      body: input.raw
    })
  }
  assert.equal((await send(signed([message('private', 'Private text')]))).status, 200)
  assert.equal((await send(signed([message('stop', 'STOP')]))).status, 502)
})
