import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHuntHandlers, huntCodeFor, seedHashFor } from './bash-hunt.js'

function fakeRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

function memoryRepo() {
  const rows = new Map()
  return {
    async saveScore(code, seedHash, result) {
      const prev = rows.get(code)
      if (prev && prev.seedHash !== seedHash) return { collision: true }
      const best = prev && prev.score > result.score ? prev : { ...result, seedHash }
      rows.set(code, best)
      return { collision: false, best: { code, score: best.score, total: best.total, mode: best.mode } }
    },
    async top() {
      return [...rows.entries()]
        .map(([code, row]) => ({ code, score: row.score, total: row.total, mode: row.mode }))
        .sort((a, b) => b.score - a.score)
    },
  }
}

const post = (handler, body) => {
  const res = fakeRes()
  return handler({ method: 'POST', body }, res).then(() => res)
}

test('huntCodeFor is deterministic and adjective-animal shaped', () => {
  const a = huntCodeFor('seed-abcdef12')
  assert.equal(a, huntCodeFor('seed-abcdef12'))
  assert.match(a, /^[a-z]+-[a-z]+$/)
})

test('different seeds usually produce different codes', () => {
  const codes = new Set()
  for (let i = 0; i < 200; i++) codes.add(huntCodeFor(`player-${i}-xxxx`))
  assert.ok(codes.size > 100, `only ${codes.size} distinct codes from 200 seeds`)
})

test('seed hash differs from the code and is stable', () => {
  assert.equal(seedHashFor('seed-abcdef12'), seedHashFor('seed-abcdef12'))
  assert.notEqual(seedHashFor('seed-abcdef12'), huntCodeFor('seed-abcdef12'))
})

test('code rejects short or malformed seeds', async () => {
  const handlers = createHuntHandlers({ repo: memoryRepo() })
  for (const seed of ['short', 'has spaces here', '', undefined, 42]) {
    const res = await post(handlers.code, { seed })
    assert.equal(res.statusCode, 400, `seed ${JSON.stringify(seed)} should be rejected`)
  }
})

test('code returns the same value the submit path stores', async () => {
  const handlers = createHuntHandlers({ repo: memoryRepo() })
  const res = await post(handlers.code, { seed: 'player-seed-01' })
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.code, huntCodeFor('player-seed-01'))
})

test('submit keeps only the best score for a player', async () => {
  const handlers = createHuntHandlers({ repo: memoryRepo() })
  const seed = 'player-seed-02'
  await post(handlers.submit, { seed, score: 7, total: 10, mode: 'easy' })
  const lower = await post(handlers.submit, { seed, score: 3, total: 10, mode: 'easy' })
  assert.equal(lower.body.score, 7)
  const higher = await post(handlers.submit, { seed, score: 9, total: 10, mode: 'easy' })
  assert.equal(higher.body.score, 9)
})

test('submit rejects out-of-range and missing fields', async () => {
  const handlers = createHuntHandlers({ repo: memoryRepo() })
  const seed = 'player-seed-03'
  const bad = [
    { score: 11, total: 10, mode: 'easy' },
    { score: -1, total: 10, mode: 'easy' },
    { score: 1, total: 0, mode: 'easy' },
    { score: 1, total: 10, mode: '' },
    { score: 1.5, total: 10, mode: 'easy' },
  ]
  for (const body of bad) {
    const res = await post(handlers.submit, { seed, ...body })
    assert.equal(res.statusCode, 400, JSON.stringify(body))
  }
})

test('submit returns 409 when the repo reports a code collision', async () => {
  const handlers = createHuntHandlers({ repo: { saveScore: async () => ({ collision: true }), top: async () => [] } })
  const res = await post(handlers.submit, { seed: 'player-seed-04', score: 1, total: 10, mode: 'easy' })
  assert.equal(res.statusCode, 409)
})

test('leaderboard splits entries by mode and sorts by score', async () => {
  const repo = memoryRepo()
  const handlers = createHuntHandlers({ repo })
  await post(handlers.submit, { seed: 'player-seed-05', score: 2, total: 10, mode: 'senior' })
  await post(handlers.submit, { seed: 'player-seed-06', score: 8, total: 10, mode: 'senior' })
  await post(handlers.submit, { seed: 'player-seed-07', score: 5, total: 10, mode: 'junior' })
  const res = fakeRes()
  await handlers.leaderboard({ method: 'GET' }, res)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body.entries.senior.map((e) => e.score), [8, 2])
  assert.deepEqual(res.body.entries.junior.map((e) => e.score), [5])
})

test('submit rejects a negative or non-integer hintsUsed', async () => {
  const handlers = createHuntHandlers({ repo: memoryRepo() })
  for (const hintsUsed of [-1, 1.5, 'two']) {
    const res = await post(handlers.submit, { seed: 'player-seed-08', score: 1, total: 10, mode: 'senior', hintsUsed })
    assert.equal(res.statusCode, 400, `hintsUsed ${JSON.stringify(hintsUsed)}`)
  }
})
