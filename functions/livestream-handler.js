import { validateArtist, validateStream } from './livestream-validation.js'

const idPattern = /^[a-f0-9-]{36}$/
const invalidTokens = new Set([
  'auth/argument-error',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked'
])

export function createLivestreamHandler({ verifyToken, isAdmin, store, logError }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })
    const publicMatch = /^\/api\/livestream-intake\/([a-f0-9-]{36})$/.exec(req.path)
    const adminMatch = /^\/api\/livestream-admin(?:\/([a-f0-9-]{36}))?$/.exec(req.path)
    if (!publicMatch && !adminMatch) return fail(404, 'Not found.')
    const allowed = publicMatch ? ['GET', 'POST'] : ['GET', 'POST', 'PATCH']
    if (!allowed.includes(req.method)) {
      res.set('Allow', allowed.join(', '))
      return fail(405, 'Method not allowed.')
    }
    let uid
    if (adminMatch) {
      const token = /^Bearer (.+)$/.exec(req.get('authorization') ?? '')?.[1]
      if (!token) return fail(401, 'Authentication required.')
      try {
        const user = await verifyToken(token)
        if (!isAdmin(user.uid)) return fail(403, 'Admin access required.')
        uid = user.uid
      } catch (error) {
        if (invalidTokens.has(error.code)) return fail(401, 'Invalid or expired authentication.')
        logError(error)
        return fail(500, 'Could not verify authentication.')
      }
    }
    try {
      if (publicMatch) {
        const stream = await store.findStream(publicMatch[1])
        if (!stream) return fail(404, 'Intake link not found.')
        if (req.method === 'GET') {
          return res.status(200).json({
            stream: {
              id: publicMatch[1],
              title: stream.title,
              date: stream.date,
              open: stream.open
            }
          })
        }
        if (!stream.open) return fail(410, 'This livestream intake is closed.')
        let artist
        try {
          artist = validateArtist(req.body ?? {})
        } catch (error) {
          return fail(400, error.message)
        }
        const submissionId = req.body?.submissionId
        if (typeof submissionId !== 'string' || !idPattern.test(submissionId)) {
          return fail(400, 'A valid submission ID is required. Reload the form and try again.')
        }
        const saved = await store.submitArtist(publicMatch[1], submissionId, artist)
        if (!saved) return fail(410, 'This livestream intake is closed.')
        return res.status(201).json({ ok: true })
      }
      const streamId = adminMatch[1]
      if (req.method === 'GET') {
        if (!streamId) return res.status(200).json({ streams: await store.listStreams() })
        const stream = await store.findStream(streamId)
        if (!stream) return fail(404, 'Livestream not found.')
        return res.status(200).json({ stream, artists: await store.listArtists(streamId) })
      }
      if (req.method === 'POST' && !streamId) {
        let stream
        try {
          stream = validateStream(req.body ?? {})
        } catch (error) {
          return fail(400, error.message)
        }
        return res.status(201).json({ stream: await store.createStream(stream, uid) })
      }
      if (req.method === 'PATCH' && streamId) {
        if (typeof req.body?.open !== 'boolean')
          return fail(400, 'An open/closed status is required.')
        if (!(await store.setOpen(streamId, req.body.open)))
          return fail(404, 'Livestream not found.')
        return res.status(200).json({ ok: true })
      }
      return fail(405, 'Method not allowed for this path.')
    } catch (error) {
      if (error.code === 'submission-conflict') return fail(409, error.message)
      logError(error)
      return fail(500, 'Livestream request failed. Please try again.')
    }
  }
}
