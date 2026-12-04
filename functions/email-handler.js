import { SMS_ADMIN_UID } from './admin-uids.js'
import {
  EmailDeskError,
  normalizeEmail,
  validateEmailContact,
  validateEmailPreview
} from './email-policy.js'

export function createEmailHandler({
  verifyToken,
  store,
  dataReady = () => false,
  logError,
  clock = Date.now
}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })
    if (!/^\/api\/email-desk(?:\/|$)/.test(req.path)) return fail(404, 'Not found.')
    const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1]
    if (!token) return fail(401, 'Sign in to use the email desk.')
    let user
    try {
      user = await verifyToken(token)
    } catch (error) {
      if (
        [
          'auth/argument-error',
          'auth/invalid-id-token',
          'auth/id-token-expired',
          'auth/id-token-revoked',
          'auth/user-disabled'
        ].includes(error.code)
      )
        return fail(401, 'Invalid or expired sign-in.')
      logError(error)
      return fail(500, 'Could not verify sign-in.')
    }
    if (user.uid !== SMS_ADMIN_UID)
      return fail(403, 'This account is not authorized for the email desk.')
    if (!dataReady())
      return fail(
        503,
        'Email storage is disabled until Firestore rules, IAM, and privacy review are approved.'
      )
    const path = req.path.slice('/api/email-desk'.length) || '/'
    const body = req.body || {}
    try {
      if (path === '/contacts' && req.method === 'GET') {
        const cursor = req.query?.cursor
        if (cursor && (typeof cursor !== 'string' || !/^[a-f0-9]{64}$/.test(cursor)))
          throw new EmailDeskError('Invalid contact cursor.')
        return res.json(await store.list(cursor))
      }
      if (path === '/contacts' && req.method === 'POST') {
        if (
          !Number.isFinite(user.auth_time) ||
          clock() / 1000 - user.auth_time > 600 ||
          user.auth_time > clock() / 1000 + 60
        )
          throw new EmailDeskError('Verify your identity again before reviewing contacts.', 428)
        if (body.reviewed !== true) throw new EmailDeskError('Explicit review is required.')
        if (!Array.isArray(body.contacts) || !body.contacts.length || body.contacts.length > 50)
          throw new EmailDeskError('Submit 1 to 50 reviewed contacts.')
        const rows = body.contacts.map(validateEmailContact)
        if (new Set(rows.map((row) => row.email)).size !== rows.length)
          throw new EmailDeskError('Remove duplicate addresses before importing.')
        const results = []
        for (const row of rows) results.push(await store.importContact(row, user.uid))
        return res.json({ results })
      }
      if (path === '/suppressions' && req.method === 'POST') {
        const email = normalizeEmail(body.email)
        if (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.length > 500)
          throw new EmailDeskError('A suppression reason is required.')
        await store.suppress(email, body.reason.trim(), user.uid)
        return res.json({ ok: true })
      }
      if (path === '/preview' && req.method === 'POST')
        return res.json({ preview: await store.preview(validateEmailPreview(body)) })
      if (path === '/send' && req.method === 'POST')
        throw new EmailDeskError(
          'Live email campaigns are not implemented. No email was sent.',
          409
        )
      return fail(404, 'Not found.')
    } catch (error) {
      if (error instanceof EmailDeskError) return fail(error.status, error.message)
      logError(error)
      return fail(500, 'Email desk request failed. Check saved contacts before retrying an import.')
    }
  }
}
