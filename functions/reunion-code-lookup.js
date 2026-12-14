import { timingSafeEqual } from 'node:crypto'

const sameSecret = (provided, expected) => {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Read-only check used by the Bash functions, which cannot read Reunion's Firestore directly.
export function createReunionCodeLookupHandler({ getSecret, codeExists, logError }) {
  return async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method_not_allowed' })
      return
    }
    if (!sameSecret(req.get('x-lookup-secret'), getSecret())) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (!code) {
      res.status(400).json({ error: 'code_required' })
      return
    }
    try {
      res.status(200).json({ exists: await codeExists(code) })
    } catch (error) {
      logError(error)
      res.status(500).json({ error: 'lookup_failed' })
    }
  }
}
