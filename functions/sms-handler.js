import {
  SMS_ADMIN_UID,
  SMS_LIVE_BLOCKERS,
  SmsError,
  text,
  validateCampaign,
  validateContact,
  validateConsent
} from './sms-policy.js'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const contactId = /^[a-f0-9]{64}$/
const gatewayStatuses = [
  'online; monitoring only',
  'online; dispatching',
  'offline or authentication failed',
  'worker stopped'
]

// Mounted only on the IAM-private worker function, not the browser API.
export function createSmsHeartbeatHandler({
  store,
  logError,
  dataReady = () => false,
  liveReady = () => false
}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST required.' })
    if (!dataReady())
      return res
        .status(503)
        .json({ error: 'Shared SMS storage awaits deployed rules/IAM approval.' })
    const body = req.body
    try {
      if (body?.action === 'claim') {
        if (!liveReady()) return res.json({ wait: 60, reason: 'live-disabled' })
        return res.json(await store.claim(Date.now()))
      }
      if (body?.action === 'authorize') {
        if (
          !uuid.test(body.campaignId) ||
          !contactId.test(body.recipientId) ||
          !uuid.test(body.claimId)
        )
          return res.status(400).json({ error: 'Invalid send authorization.' })
        if (!liveReady()) return res.json({ allowed: false })
        return res.json(await store.authorize(body, Date.now()))
      }
      if (body?.action === 'report') {
        if (
          !liveReady() ||
          !uuid.test(body.campaignId) ||
          !contactId.test(body.recipientId) ||
          !uuid.test(body.claimId) ||
          !['accepted', 'rejected', 'unknown'].includes(body.outcome)
        )
          return res.status(400).json({ error: 'Invalid send report.' })
        const text = (value) => (typeof value === 'string' ? value.slice(0, 200) : '')
        return res.json(
          await store.report({
            campaignId: body.campaignId,
            recipientId: body.recipientId,
            claimId: body.claimId,
            outcome: body.outcome,
            gatewayMessageId: text(body.gatewayMessageId),
            detail: text(body.detail)
          })
        )
      }
      if (
        !body ||
        typeof body.reachable !== 'boolean' ||
        !['monitor-only', 'dispatch'].includes(body.mode) ||
        (body.mode === 'dispatch' && !liveReady()) ||
        !gatewayStatuses.includes(body.gatewayStatus)
      )
        return res.status(400).json({ error: 'Invalid monitor heartbeat.' })
      await store.heartbeat({
        reachable: body.reachable,
        mode: body.mode,
        gatewayStatus: body.gatewayStatus
      })
      return res.json({ ok: true })
    } catch (error) {
      if (error instanceof SmsError) return res.status(error.status).json({ error: error.message })
      logError(error)
      return res.status(500).json({ error: 'Worker request was not persisted.' })
    }
  }
}

export function createSmsHandler({
  verifyToken,
  store,
  logError,
  clock = Date.now,
  dataReady = () => false,
  liveReady = () => false
}) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })
    if (!req.path.startsWith('/api/reunion-sms')) return fail(404, 'Not found.')
    const token = /^Bearer (.+)$/.exec(req.get('authorization') || '')?.[1]
    if (!token) return fail(401, 'Sign in to use the SMS Desk.')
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
      return fail(403, 'This account is not authorized for the Reunion SMS Desk.')
    if (!dataReady())
      return fail(
        503,
        'Shared SMS storage is disabled until deployed rules/IAM and privacy review are approved. Set SMS_DATA_ACCESS_APPROVED only after verification.'
      )
    const path = req.path.slice('/api/reunion-sms'.length) || '/'
    const body = req.body || {}
    function recentReview() {
      if (
        !Number.isFinite(user.auth_time) ||
        clock() / 1000 - user.auth_time > 600 ||
        user.auth_time > clock() / 1000 + 60
      )
        throw new SmsError(
          'Verify your identity again before this action (sign-in must be within 10 minutes).',
          428
        )
      if (body.reviewed !== true) throw new SmsError('Explicit human review is required.')
    }
    try {
      if (path === '/' && req.method === 'GET')
        return res.json({
          ...(await store.summary()),
          control: await store.control(),
          liveEnabled: liveReady(),
          liveBlockers: liveReady() ? [] : SMS_LIVE_BLOCKERS
        })
      if (path === '/contacts' && req.method === 'GET') {
        const cursor = req.query?.cursor
        if (cursor && (typeof cursor !== 'string' || !contactId.test(cursor)))
          throw new SmsError('Invalid contact cursor.')
        return res.json(await store.listContacts(cursor))
      }
      if (path === '/firebase-source' && req.method === 'POST') {
        const source = text(body.source, 'Participant source', 80)
        if (!/^(participants_20\d{2}|applications_2025|orders_2025)$/.test(source))
          throw new SmsError(
            'Choose a Reunion participant collection or a supported 2025 legacy source.'
          )
        return res.json({ candidates: await store.firebaseCandidates(source) })
      }
      if (path === '/imports' && req.method === 'POST') {
        recentReview()
        if (
          !uuid.test(body.importId) ||
          !Number.isInteger(body.chunk) ||
          body.chunk < 0 ||
          body.chunk > 500 ||
          !Array.isArray(body.rows) ||
          !body.rows.length ||
          body.rows.length > 50
        )
          throw new SmsError('Use an import ID and chunks of up to 50 reviewed rows.')
        const seen = new Set()
        const rows = body.rows.map((row) => {
          if (!row || typeof row !== 'object' || Array.isArray(row))
            throw new SmsError('Each import row must be a contact object.')
          if (!Number.isInteger(row.row) || row.row < 1 || row.row > 5000 || seen.has(row.row))
            throw new SmsError('Import rows must have distinct row numbers from 1 to 5,000.')
          seen.add(row.row)
          return { ...validateContact(row), row: row.row }
        })
        return res.json({
          results: await store.importChunk(body.importId, body.chunk, rows, user.uid)
        })
      }
      if (path === '/preview' && req.method === 'POST')
        return res.json({ plan: await store.plan(validateCampaign(body)) })
      if (path === '/campaigns' && req.method === 'POST') {
        recentReview()
        if (!uuid.test(body.id)) throw new SmsError('Invalid campaign ID.')
        if (body.mode !== 'dry-run') throw new SmsError(SMS_LIVE_BLOCKERS.join(' '), 409)
        if (!contactId.test(body.previewFingerprint))
          throw new SmsError('Generate a server-side preview before saving a dry run.')
        return res.status(201).json({
          campaign: await store.createDryRun(
            validateCampaign(body),
            body.id,
            user.uid,
            body.previewFingerprint
          )
        })
      }
      const match = /^\/campaigns\/([^/]+)$/.exec(path)
      if (match && uuid.test(match[1])) {
        if (req.method === 'GET') {
          const cursor = req.query?.cursor
          if (cursor && (typeof cursor !== 'string' || !contactId.test(cursor)))
            throw new SmsError('Invalid campaign cursor.')
          return res.json(await store.campaignDetails(match[1], cursor))
        }
        if (req.method === 'POST') {
          if (body.action === 'launch') {
            recentReview()
            if (!liveReady()) throw new SmsError(SMS_LIVE_BLOCKERS.join(' '), 409)
            await store.launch(match[1], user.uid)
            return res.json({ ok: true })
          }
          if (!['pause', 'resume', 'cancel'].includes(body.action))
            throw new SmsError('Choose pause, resume, or cancel.')
          if (body.action === 'resume') recentReview()
          await store.campaignAction(match[1], body.action, user.uid)
          return res.json({ ok: true })
        }
      }
      if (path === '/emergency-pause' && req.method === 'POST') {
        if (body.clear === true) {
          recentReview()
          await store.clearEmergencyPause(user.uid)
        } else await store.emergencyPause(user.uid)
        return res.json({ ok: true })
      }
      if (path === '/suppressions' && req.method === 'POST') {
        const contact = validateContact({
          ...body,
          name: '',
          source: 'manual',
          tags: [],
          consent: { status: 'withdrawn', evidence: '' }
        })
        await store.suppress(contact.phone, text(body.reason, 'Suppression reason', 500), user.uid)
        return res.json({ ok: true })
      }
      const consentMatch = /^\/contacts\/([a-f0-9]{64})\/consent$/.exec(path)
      if (consentMatch && req.method === 'POST') {
        recentReview()
        const consent = validateConsent(body.consent)
        if (consent.status === 'withdrawn')
          throw new SmsError('Use the suppression action to withdraw consent.')
        await store.reviewConsent(consentMatch[1], consent, user.uid)
        return res.json({ ok: true })
      }
      const inboxMatch = /^\/inbox\/([a-f0-9]{64})$/.exec(path)
      if (inboxMatch && req.method === 'POST') {
        recentReview()
        await store.reviewInbox(
          inboxMatch[1],
          text(body.replyDraft, 'Reply draft', 1500, false),
          user.uid
        )
        return res.json({ ok: true })
      }
      return fail(404, 'SMS Desk endpoint not found.')
    } catch (error) {
      if (error instanceof SmsError) return fail(error.status, error.message)
      logError(error)
      return fail(
        500,
        'SMS Desk operation failed. No sending success is implied; refresh before retrying.'
      )
    }
  }
}
