import { Buffer } from 'node:buffer'
import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import process from 'node:process'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { REUNION_ADMIN_UIDS } from '../functions/admin-uids.js'
import { createLivestreamHandler } from '../functions/livestream-handler.js'

export function createLocalLivestreamStore(filePath) {
  let pending = Promise.resolve()

  function run(operation, write = false) {
    const result = pending.then(async () => {
      let state
      try {
        state = JSON.parse(await readFile(filePath, 'utf8'))
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        state = { streams: [], artists: {} }
      }
      if (!Array.isArray(state.streams) || !state.artists || typeof state.artists !== 'object') {
        throw new Error('Invalid local livestream data.')
      }
      const value = operation(state)
      if (write) {
        const temporaryFile = join(dirname(filePath), `.livestreams-${randomUUID()}.local`)
        try {
          await writeFile(temporaryFile, JSON.stringify(state, null, 2) + '\n', {
            mode: 0o600,
            flag: 'wx'
          })
          await rename(temporaryFile, filePath)
        } catch (error) {
          try {
            await unlink(temporaryFile)
          } catch (cleanupError) {
            if (cleanupError.code !== 'ENOENT')
              console.error('Unable to remove temporary livestream file:', cleanupError)
          }
          throw error
        }
      }
      return value
    })
    pending = result.then(
      () => undefined,
      () => undefined
    )
    return result
  }

  return {
    findStream: (id) => run((state) => state.streams.find((stream) => stream.id === id) ?? null),
    listStreams: () => run((state) => state.streams.sort((a, b) => b.date.localeCompare(a.date))),
    createStream: (data, uid) =>
      run((state) => {
        const stream = {
          ...data,
          id: randomUUID(),
          open: true,
          createdBy: uid,
          createdAt: new Date().toISOString()
        }
        state.streams.push(stream)
        state.artists[stream.id] = []
        return stream
      }, true),
    setOpen: (id, open) =>
      run((state) => {
        const stream = state.streams.find((stream) => stream.id === id)
        if (!stream) return false
        stream.open = open
        return true
      }, true),
    submitArtist: (id, submissionId, data) =>
      run((state) => {
        if (!state.streams.find((stream) => stream.id === id)?.open) return false
        const existing = state.artists[id].find((artist) => artist.id === submissionId)
        if (
          existing &&
          Object.entries(data).some(
            ([key, value]) => JSON.stringify(existing[key]) !== JSON.stringify(value)
          )
        ) {
          throw Object.assign(
            new Error(
              'An earlier attempt already saved different information. Contact the organizer for corrections, or reload to send a new entry.'
            ),
            {
              code: 'submission-conflict'
            }
          )
        }
        if (!existing)
          state.artists[id].push({
            ...data,
            id: submissionId,
            submittedAt: new Date().toISOString()
          })
        return true
      }, true),
    listArtists: (id) => run((state) => state.artists[id] ?? [])
  }
}

export function createLivestreamDevMiddleware({
  filePath,
  verifyToken,
  isAdmin,
  logError = console.error
}) {
  const handler = createLivestreamHandler({
    store: createLocalLivestreamStore(filePath),
    verifyToken,
    isAdmin,
    logError
  })
  return async (req, res, next) => {
    const path = new URL(req.url, 'http://localhost').pathname
    if (!/^\/api\/livestream-(?:admin|intake)(?:\/|$)/.test(path)) return next()
    res.set = (name, value) => {
      res.setHeader(name, value)
      return res
    }
    res.status = (code) => {
      res.statusCode = code
      return res
    }
    res.json = (body) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(body))
      return res
    }
    req.path = path
    req.get = (name) => req.headers[name.toLowerCase()]
    if (['POST', 'PATCH'].includes(req.method)) {
      try {
        const chunks = []
        let bytes = 0
        for await (const chunk of req) {
          bytes += chunk.length
          if (bytes > 262144) return res.status(413).json({ error: 'Request body is too large.' })
          chunks.push(chunk)
        }
        const body = Buffer.concat(chunks).toString('utf8')
        req.body = body ? JSON.parse(body) : {}
      } catch (error) {
        if (error instanceof SyntaxError)
          return res.status(400).json({ error: 'Invalid JSON request body.' })
        logError(error)
        return res.status(500).json({ error: 'Could not read the request.' })
      }
    }
    await handler(req, res)
  }
}

/** @returns {import('vite').Plugin} */
export function livestreamDevPlugin() {
  return {
    name: 'local-livestream-intake',
    apply: 'serve',
    configureServer(server) {
      const appName = 'livestream-dev-auth'
      const projectId = process.env.VITE_APP_FESTIVALL_PROJECT_ID || 'festivall-6969'
      const app =
        getApps().find((item) => item.name === appName) || initializeApp({ projectId }, appName)
      server.middlewares.use(
        createLivestreamDevMiddleware({
          filePath: join(server.config.root, '.livestreams.local'),
          verifyToken: (token) => getAuth(app).verifyIdToken(token),
          isAdmin: (uid) => REUNION_ADMIN_UIDS.includes(uid),
          logError: (error) => console.error('Local livestream request failed:', error)
        })
      )
    }
  }
}
