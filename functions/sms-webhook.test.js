import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createSmsWebhookHandler, isStopRequest, verifyWebhook, webhookEvents } from './sms-webhook.js'

const key = 'synthetic-key-used-only-for-tests-123456'
const device = 'synthetic-device'
test('inbound persistence is disabled until deployment approval', async () => {
  const handler = createSmsWebhookHandler({
    store: { recordWebhook: () => assert.fail('No inbound persistence before approval.') },
    signingKey: () => key,
    deviceId: () => device,
    logError: () => assert.fail('No storage error expected.')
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
  await handler({ method: 'POST' }, response)
  assert.equal(response.code, 503)
})
const received = (message = 'STOP') => ({
  id: 'event-1',
  deviceId: device,
  event: 'sms:received',
  payload: {
    messageId: 'message-1',
    phoneNumber: '+13065550100',
    message,
    receivedAt: '2026-12-01T20:00:00Z'
  }
})
test('shortcode notifications cannot invalidate a valid STOP in the same gateway batch', () => {
  const stop = received()
  const body = {
    ...stop,
    event: 'sms:batch:received',
    payload: {
      messages: [
        {
          ...stop.payload,
          messageId: 'shortcode-1',
          phoneNumber: '35533',
          message: 'Service notification'
        },
        stop.payload
      ]
    }
  }
  const events = webhookEvents(body, device)
  assert.equal(events.length, 2)
  assert.equal(events[0].phone, null)
  assert.equal(events[0].sender, '35533')
  assert.equal(events[0].replyDraft, '')
  assert.equal(events[1].phone, '+13065550100')
  assert.equal(events[1].keyword, 'STOP')
})
function signed(body) {
  const raw = Buffer.from(JSON.stringify(body))
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = createHmac('sha256', key).update(raw).update(timestamp).digest('hex')
  return { raw, timestamp, signature }
}
test('webhooks verify exact raw body plus timestamp, rejecting tampering, expiry and malformed signatures', () => {
  const { raw, timestamp, signature } = signed(received())
  assert.equal(verifyWebhook(raw, timestamp, signature, key), true)
  assert.equal(verifyWebhook(Buffer.from('{}'), timestamp, signature, key), false)
  assert.equal(verifyWebhook(raw, timestamp, 'bad', key), false)
  assert.equal(verifyWebhook(raw, timestamp, signature, key, Date.now() + 301000), false)
  assert.equal(verifyWebhook(raw, timestamp, signature, ''), false)
})
test('STOP aliases and keyword drafts are normalized without executing sensitive actions', () => {
  for (const message of ['STOP', ' stop ', 'STOPALL', 'unsubscribe', 'QUIT!'])
    assert.equal(webhookEvents(received(message), device)[0].keyword, 'STOP')
  for (const message of ['TICKETS', 'MAP', 'VOLUNTEER', 'HELP']) {
    const event = webhookEvents(received(message), device)[0]
    assert.equal(event.keyword, message)
    assert.ok(event.replyDraft)
  }
  assert.equal(webhookEvents(received('Please tell me about volunteering'), device)[0].keyword, '')
  assert.throws(() => webhookEvents(received(), 'wrong-device'), /Unrecognized/)
})
test('batch and individual inbound events share the same deduplication key', () => {
  const event = received()
  const batch = { ...event, event: 'sms:batch:received', payload: { messages: [event.payload] } }
  assert.equal(webhookEvents(event, device)[0].key, webhookEvents(batch, device)[0].key)
  assert.throws(() => webhookEvents({ ...event, payload: {} }, device), /ID/)
})
test('documented sender field identifies STOP senders for individual and batch events', () => {
  const event = received()
  delete event.payload.phoneNumber
  event.payload.sender = '+13065550100'
  event.payload.recipient = '+13065550199'
  const individual = webhookEvents(event, device)[0]
  const batch = webhookEvents(
    { ...event, event: 'sms:batch:received', payload: { messages: [event.payload] } },
    device
  )[0]
  assert.equal(individual.phone, '+13065550100')
  assert.equal(individual.keyword, 'STOP')
  assert.equal(batch.key, individual.key)
  const both = webhookEvents(
    { ...event, payload: { ...event.payload, phoneNumber: '+13065550199' } },
    device
  )[0]
  assert.equal(both.phone, '+13065550100')
})
test('receiver persists only STOP messages and returns errors on failed persistence', async () => {
  const calls = []
  const body = [
    received('HELP'),
    { ...received(), payload: { ...received().payload, messageId: 'stop-2' } }
  ]
  const signedBody = signed(body)
  const handler = createSmsWebhookHandler({
    dataReady: () => true,
    store: { recordWebhook: async (event) => calls.push(event) },
    signingKey: () => key,
    deviceId: () => device,
    logError: () => assert.fail('Unexpected error')
  })
  const res = {
    code: 200,
    set() {},
    status(code) {
      this.code = code
      return this
    },
    json(body) {
      this.body = body
    }
  }
  await handler(
    {
      method: 'POST',
      body,
      rawBody: signedBody.raw,
      get: (name) => (name === 'X-Timestamp' ? signedBody.timestamp : signedBody.signature)
    },
    res
  )
  assert.equal(res.code, 200)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].keyword, 'STOP')
  const failed = createSmsWebhookHandler({
    dataReady: () => true,
    store: {
      recordWebhook: async () => {
        throw new Error('DB unavailable')
      }
    },
    signingKey: () => key,
    deviceId: () => device,
    logError: () => {}
  })
  await failed(
    {
      method: 'POST',
      body,
      rawBody: signedBody.raw,
      get: (name) => (name === 'X-Timestamp' ? signedBody.timestamp : signedBody.signature)
    },
    res
  )
  assert.equal(res.code, 500)
})

test('downloaded MMS texts are read from body, with namespaced IDs and STOP detection', () => {
  const mms = (messages) => ({ event: 'mms:batch:downloaded', deviceId: 'device', payload: { messages } })
  const base = { sender: '+13065550100', receivedAt: '2026-12-14T14:38:05.000-06:00', attachments: [] }
  const [keyword, stop, imageOnly] = webhookEvents(
    mms([
      { ...base, messageId: 42, body: '#nextevent' },
      { ...base, messageId: '43', body: 'Stop' },
      { ...base, messageId: 44, body: null }
    ]),
    'device'
  )
  assert.equal(keyword.type, 'sms:received')
  assert.equal(keyword.messageId, 'mms-42')
  assert.equal(keyword.message, '#nextevent')
  assert.equal(stop.keyword, 'STOP')
  assert.equal(imageOnly.message, '')
  assert.throws(
    () => webhookEvents({ event: 'mms:downloaded', deviceId: 'device', payload: { ...base, body: 'x' } }, 'device'),
    /message\/event ID/
  )
})

test('STOP requests match any casing, #tags, punctuation and short follow-ups', () => {
  for (const message of [
    'STOP', 'stop', 'Stop.', '#stop', '#STOP', '# Stop', 'stop!!!', 'Stop please', 'STOP ALL',
    'stop texting me', 'Please stop messaging me', 'unsubscribe', 'Unsub', '#unsubscribe',
    'opt out', 'Opt-out', 'optout', 'remove me from this list', 'take me off your list',
    "don't text me", 'END', 'cancel', 'Quit!', 'no more'
  ])
    assert.equal(isStopRequest(message), true, message)
  for (const message of [
    '#nextevent', 'see you at the end of the night', 'cant wait, dont stop the music',
    'can I cancel my ticket?', 'what time does it end', 'non-stop fun', '#stopthevibes', ''
  ])
    assert.equal(isStopRequest(message), false, message)
})
