import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createReunionCodeLookupHandler } from './reunion-code-lookup.js'

const run = async (handler, { method = 'POST', secret = 'shh', body = { code: 'ABC' } } = {}) => {
  const res = { statusCode: 200, payload: undefined }
  res.status = (code) => ((res.statusCode = code), res)
  res.json = (payload) => ((res.payload = payload), res)
  await handler({ method, body, get: (name) => (name === 'x-lookup-secret' ? secret : undefined) }, res)
  return res
}

const make = (overrides = {}) =>
  createReunionCodeLookupHandler({
    getSecret: () => 'shh',
    codeExists: async () => true,
    logError: () => {},
    ...overrides
  })

test('returns exists true for a known participant code', async () => {
  const res = await run(make())
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.payload, { exists: true })
})

test('returns exists false for an unknown code', async () => {
  const res = await run(make({ codeExists: async () => false }))
  assert.deepEqual(res.payload, { exists: false })
})

test('rejects a wrong or missing secret', async () => {
  assert.equal((await run(make(), { secret: 'nope' })).statusCode, 401)
  assert.equal((await run(make(), { secret: '' })).statusCode, 401)
})

test('rejects non-POST methods', async () => {
  assert.equal((await run(make(), { method: 'GET' })).statusCode, 405)
})

test('requires a code', async () => {
  assert.equal((await run(make(), { body: {} })).statusCode, 400)
})

test('reports lookup failures as 500 without leaking detail', async () => {
  let logged
  const res = await run(
    make({
      codeExists: async () => {
        throw new Error('boom')
      },
      logError: (error) => (logged = error)
    })
  )
  assert.equal(res.statusCode, 500)
  assert.deepEqual(res.payload, { error: 'lookup_failed' })
  assert.equal(logged.message, 'boom')
})
