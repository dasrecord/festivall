import { randomUUID } from 'node:crypto'

export const WEDDING_DRAFT_DAYS = 30
export const MAX_DRAFT_CHARS = 60000

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const codePattern = /^[a-f0-9]{5}$/
const mismatch = 'That code and email do not match a saved draft.'

export const defaultDraftCode = () => randomUUID().slice(0, 5)

export function createWeddingDraftHandler({
  store,
  postRelay,
  now = () => new Date(),
  makeCode = defaultDraftCode,
  logError = () => {}
}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })

    const route = req.path
    if (route !== '/api/wedding-draft/save' && route !== '/api/wedding-draft/load') {
      return fail(404, 'Not found.')
    }
    if (req.method !== 'POST') {
      res.set('Allow', 'POST')
      return fail(405, 'Method not allowed.')
    }

    const body = req.body ?? {}
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!emailPattern.test(email) || email.length > 254) {
      return fail(400, 'Enter a valid email address.')
    }

    const isExpired = (record) => Date.parse(record.expiresAt) <= now().getTime()
    const emailMatches = (record) => record.email === email && !isExpired(record)
    const code = typeof body.code === 'string' ? body.code.trim().toLowerCase() : ''

    try {
      if (route === '/api/wedding-draft/load') {
        if (!codePattern.test(code)) return fail(404, mismatch)
        const record = await store.find(code)
        if (!record || !emailMatches(record)) return fail(404, mismatch)
        return res.status(200).json({ draft: record.draft })
      }

      const draft = body.draft
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
        return fail(400, 'Draft is missing.')
      }
      if (JSON.stringify(draft).length > MAX_DRAFT_CHARS) {
        return fail(413, 'Draft is too large to save.')
      }

      const expiresAt = new Date(
        now().getTime() + WEDDING_DRAFT_DAYS * 24 * 60 * 60 * 1000
      ).toISOString()

      if (codePattern.test(code)) {
        const existing = await store.find(code)
        if (!existing || !emailMatches(existing)) return fail(404, mismatch)
        await store.update(code, { draft, expiresAt })
        return res.status(200).json({ code, updated: true, expiresAt })
      }

      let newCode = makeCode()
      for (let attempt = 0; attempt < 5 && (await store.find(newCode)); attempt += 1) {
        newCode = makeCode()
      }
      if (await store.find(newCode))
        return fail(500, 'Could not create a draft code. Please try again.')

      const sent = await postRelay('/wedding_email', {
        value1: email,
        value2: 'Your wedding booking draft code',
        value3:
          `Your Das Record wedding booking draft code is ${newCode}.\n\n` +
          `To pick up where you left off, go to festivall.ca/wedding-intake, open "Save or resume", ` +
          `and enter this code with this email address. The draft is kept for ${WEDDING_DRAFT_DAYS} days.`
      })
      // Skipped sends (notifications disabled) must not save a draft the visitor can't receive.
      if (sent !== true)
        return fail(503, 'Email is not available right now. Please try again later.')
      await store.create(newCode, { email, draft, expiresAt, createdAt: now().toISOString() })
      return res.status(200).json({ code: newCode, updated: false, expiresAt })
    } catch (error) {
      logError(error)
      return fail(500, 'Could not save your draft. Please try again.')
    }
  }
}
