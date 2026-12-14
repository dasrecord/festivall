import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createReunionCodeLookup } from './bash-reunion-lookup.js'

const fakeFetch = (status, body) => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return { ok: status < 400, status, json: async () => body }
  }
  return { fetchImpl, calls }
}

test('posts the code with the shared secret and returns exists', async () => {
  const { fetchImpl, calls } = fakeFetch(200, { exists: true })
  const lookup = createReunionCodeLookup({ getUrl: () => 'https://example.test/lookup', getSecret: () => 's3cret', fetchImpl })
  assert.equal(await lookup('ABC123'), true)
  assert.equal(calls[0].url, 'https://example.test/lookup')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.headers['x-lookup-secret'], 's3cret')
  assert.deepEqual(JSON.parse(calls[0].init.body), { code: 'ABC123' })
})

test('returns false when the code is unknown', async () => {
  const { fetchImpl } = fakeFetch(200, { exists: false })
  const lookup = createReunionCodeLookup({ getUrl: () => 'x', getSecret: () => 's', fetchImpl })
  assert.equal(await lookup('nope'), false)
})

test('throws on a non-OK response so callers fail closed', async () => {
  const { fetchImpl } = fakeFetch(401, { error: 'unauthorized' })
  const lookup = createReunionCodeLookup({ getUrl: () => 'x', getSecret: () => 's', fetchImpl })
  await assert.rejects(lookup('ABC'), /status 401/)
})
