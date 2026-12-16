import { createHash } from 'node:crypto'

// 32 x 32 = 1024 codes. Two seeds can map to the same code; submit rejects the second one with 409.
const ADJECTIVES = [
  'brave', 'bright', 'calm', 'clever', 'cosmic', 'crimson', 'daring', 'eager',
  'electric', 'fancy', 'gentle', 'golden', 'grumpy', 'happy', 'humble', 'jolly',
  'kind', 'lucky', 'mellow', 'mighty', 'nimble', 'noble', 'polar', 'quiet',
  'rapid', 'sleepy', 'silver', 'sneaky', 'swift', 'tidy', 'velvet', 'wild',
]

const ANIMALS = [
  'badger', 'beaver', 'bison', 'cobra', 'coyote', 'crane', 'falcon', 'ferret',
  'gecko', 'heron', 'husky', 'ibis', 'jaguar', 'koala', 'lemur', 'lynx',
  'marmot', 'moose', 'narwhal', 'otter', 'owl', 'panda', 'pelican', 'quokka',
  'raven', 'salmon', 'seal', 'tapir', 'toucan', 'viper', 'walrus', 'yak',
]

const SEED_PATTERN = /^[A-Za-z0-9_-]{8,64}$/
const MAX_TOTAL = 100
const LEADERBOARD_MODES = ['senior', 'junior']
const LEADERBOARD_SIZE = 5

const sha256 = (value) => createHash('sha256').update(String(value)).digest()

// Same seed always yields the same code. Each byte is 0-255 and 256 divides evenly by 32, so no bias.
export function huntCodeFor(seed) {
  const digest = sha256(seed)
  return `${ADJECTIVES[digest[0] % ADJECTIVES.length]}-${ANIMALS[digest[1] % ANIMALS.length]}`
}

export function seedHashFor(seed) {
  return sha256(`hunt:${seed}`).toString('hex')
}

function validSeed(value) {
  return typeof value === 'string' && SEED_PATTERN.test(value)
}

function validScore(body) {
  const { score, total, mode } = body ?? {}
  const hintsUsed = body?.hintsUsed ?? 0
  if (!Number.isInteger(total) || total < 1 || total > MAX_TOTAL) return null
  if (!Number.isInteger(score) || score < 0 || score > total) return null
  if (typeof mode !== 'string' || mode.length === 0 || mode.length > 20) return null
  if (!Number.isInteger(hintsUsed) || hintsUsed < 0 || hintsUsed > MAX_TOTAL) return null
  return { score, total, mode, hintsUsed }
}

export function createHuntRepo({ getDb }) {
  const collection = () => getDb().collection('scavenger_hunt')

  return {
    // Keeps the best score. A different seed hashing to the same code is a collision, not an update.
    async saveScore(code, seedHash, result) {
      const ref = collection().doc(code)
      return getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        const prev = snap.exists ? snap.data() : null
        if (prev && prev.seedHash !== seedHash) return { collision: true }
        const best = prev && prev.score > result.score ? prev : { ...result, seedHash, code }
        tx.set(ref, { ...best, code, seedHash, updatedAt: new Date() })
        return { collision: false, best: { code, score: best.score, total: best.total, mode: best.mode } }
      })
    },

    // Single-field ordering only, so no composite index is needed. Modes are split in the handler.
    async top(limit = 50) {
      const snap = await collection().orderBy('score', 'desc').limit(limit).get()
      return snap.docs.map((d) => {
        const { code, score, total, mode } = d.data()
        return { code, score, total, mode }
      })
    },
  }
}

export function createHuntHandlers({ repo }) {
  const fail = (res, status, error) => res.status(status).json({ error })

  return {
    async code(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      if (!validSeed(req.body?.seed)) return fail(res, 400, 'Invalid seed.')
      return res.status(200).json({ code: huntCodeFor(req.body.seed) })
    },

    async submit(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      const seed = req.body?.seed
      if (!validSeed(seed)) return fail(res, 400, 'Invalid seed.')
      const result = validScore(req.body)
      if (!result) return fail(res, 400, 'Invalid score.')
      try {
        const outcome = await repo.saveScore(huntCodeFor(seed), seedHashFor(seed), result)
        if (outcome.collision) return fail(res, 409, 'That code is taken. Try again from a fresh browser.')
        return res.status(200).json(outcome.best)
      } catch (error) {
        console.error('Bash hunt submit failed:', error)
        return fail(res, 500, 'Could not save the score.')
      }
    },

    async leaderboard(req, res) {
      if (req.method !== 'GET') return fail(res, 405, 'Method not allowed')
      try {
        const rows = await repo.top(50)
        const entries = {}
        for (const mode of LEADERBOARD_MODES) {
          entries[mode] = rows.filter((row) => row.mode === mode).slice(0, LEADERBOARD_SIZE)
        }
        return res.status(200).json({ entries })
      } catch (error) {
        console.error('Bash hunt leaderboard failed:', error)
        return fail(res, 500, 'Could not load the leaderboard.')
      }
    },
  }
}
