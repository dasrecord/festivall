import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPostRelay } from './relay.js'

const okResponse = { ok: true, status: 200, statusText: 'OK' }

test('relay posts JSON to the configured base URL when enabled', async () => {
  const calls = []
  const postRelay = createPostRelay({
    baseUrl: 'https://relay.example',
    isEnabled: () => true,
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      return okResponse
    }
  })

  await postRelay('/reunion_sales', { text: 'hi' })

  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://relay.example/reunion_sales')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(JSON.parse(calls[0].init.body), { text: 'hi' })
})

test('relay sends nothing and logs when notifications are disabled', async () => {
  const logs = []
  const postRelay = createPostRelay({
    baseUrl: 'https://relay.example',
    isEnabled: () => false,
    fetchImpl: async () => {
      throw new Error('fetch must not be called')
    },
    log: (message) => logs.push(message)
  })

  await postRelay('/reunion_email', { value1: 'a@b.c' })

  assert.deepEqual(logs, ['Notifications disabled; skipped relay /reunion_email'])
})

test('relay throws on a non-OK response so Stripe retries the webhook', async () => {
  const postRelay = createPostRelay({
    baseUrl: 'https://relay.example',
    isEnabled: () => true,
    fetchImpl: async () => ({ ok: false, status: 500, statusText: 'Server Error' })
  })

  await assert.rejects(postRelay('/reunion_sales', { text: 'x' }), /responded 500/)
})
