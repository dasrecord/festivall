import { createHash, randomUUID } from 'node:crypto'
import { FieldPath } from 'firebase-admin/firestore'
import {
  SmsError,
  SMS_DAILY_LIMIT_MAX,
  SMS_RATE_TIME_ZONE,
  eligibility,
  normalizePhone,
  planCampaign,
  renderMessage,
  smsSegments,
  validateCampaign,
  validateConsent,
  withinHours
} from './sms-policy.js'

export const phoneKey = (phone) => createHash('sha256').update(phone).digest('hex')
const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const now = () => new Date().toISOString()
const unpack = (snapshot) => (snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null)
const LEASE_MS = 120000
const FAILURE_LIMIT = 5
const localDay = (ms, zone) => new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(ms)
const between = (min, max) => min + Math.random() * (max - min)

export function createSmsStore(db) {
  const root = db.collection('sms_desk').doc('reunion')
  const contacts = root.collection('contacts')
  const suppressions = root.collection('suppressions')
  const campaigns = root.collection('campaigns')
  const inbox = root.collection('inbox')
  const audit = root.collection('audit')
  const status = root.collection('system').doc('worker')
  const controlRef = root.collection('system').doc('control')
  const rateRef = root.collection('system').doc('rate')
  async function readContacts(ids) {
    const results = []
    for (let i = 0; i < ids.length; i += 100) {
      const snapshots = await db.getAll(...ids.slice(i, i + 100).map((id) => contacts.doc(id)))
      results.push(...snapshots.filter((s) => s.exists).map(unpack))
    }
    return results
  }
  async function suppressionSet(phones) {
    const results = new Set()
    for (let i = 0; i < phones.length; i += 100) {
      const snapshots = await db.getAll(
        ...phones.slice(i, i + 100).map((phone) => suppressions.doc(phoneKey(phone)))
      )
      snapshots.filter((s) => s.exists).forEach((s) => results.add(s.get('phone')))
    }
    return results
  }
  async function plan(input) {
    const list = await readContacts(input.contactIds)
    const planned = planCampaign(input, list, await suppressionSet(list.map((c) => c.phone)))
    return {
      ...planned,
      fingerprint: digest({ input, recipients: planned.recipients, excluded: planned.excluded })
    }
  }
  async function suppress(phone, reason, uid) {
    const id = phoneKey(phone)
    await db.runTransaction(async (tx) => {
      const ref = suppressions.doc(id)
      const existing = await tx.get(ref)
      const contact = await tx.get(contacts.doc(id))
      if (!existing.exists) tx.create(ref, { phone, reason, createdAt: now(), createdBy: uid })
      if (contact.exists)
        tx.update(contact.ref, {
          'consent.status': 'withdrawn',
          'consent.withdrawnAt': now(),
          updatedAt: now()
        })
      tx.create(audit.doc(), { action: 'suppress', contactId: id, actor: uid, at: now(), reason })
    })
  }
  async function claim(atMs) {
    return db.runTransaction(async (tx) => {
      const control = await tx.get(controlRef)
      const rate = await tx.get(rateRef)
      const state = rate.exists ? rate.data() : {}
      // Only one outstanding claim across every campaign and worker process.
      if (state.inFlight) {
        const lease = state.inFlight
        if (Date.parse(lease.until) > atMs) return { wait: 10, reason: 'awaiting-report' }
        const campaignRef = campaigns.doc(lease.campaignId)
        const recipientRef = campaignRef.collection('recipients').doc(lease.recipientId)
        const campaign = await tx.get(campaignRef)
        const recipient = await tx.get(recipientRef)
        if (recipient.get('status') === 'sending' && recipient.get('claimId') === lease.claimId) {
          tx.update(recipientRef, { status: 'unknown', runsDone: campaign.get('runs') })
          tx.update(campaignRef, {
            recipientCursor: recipient.id,
            unknownCount: (campaign.get('unknownCount') || 0) + 1,
            ...(campaign.get('status') === 'running'
              ? {
                  status: 'paused',
                  pauseReason:
                    'A send had an unknown outcome (the worker stopped mid-send). Check the phone, then resume.'
                }
              : {}),
            updatedAt: now()
          })
        }
        tx.set(rateRef, { ...state, inFlight: null })
        return { wait: 1, reason: 'expired-claim' }
      }
      if (control.get('paused') === true) return { wait: 60, reason: 'paused' }
      if (state.nextAt && Date.parse(state.nextAt) > atMs)
        return { wait: Math.ceil((Date.parse(state.nextAt) - atMs) / 1000), reason: 'pacing' }
      const live = (await tx.get(campaigns.where('status', '==', 'running').limit(10))).docs.sort(
        (a, b) => String(a.get('createdAt')).localeCompare(String(b.get('createdAt')))
      )
      let wait = 60
      let reason = 'idle'
      const hold = (seconds, why) => {
        if (reason === 'idle' || seconds < wait) {
          wait = Math.max(1, Math.ceil(seconds))
          reason = why
        }
      }
      for (const doc of live) {
        const campaign = doc.data()
        const { pacing } = campaign
        const startsIn = Date.parse(campaign.nextRunAt) - atMs
        if (startsIn > 0) {
          hold(Math.min(60, startsIn / 1000), 'scheduled')
          continue
        }
        const today = localDay(atMs, SMS_RATE_TIME_ZONE)
        const sentToday = state.day === today ? state.count : 0
        const recent = (state.recent || []).filter((r) => r.t > atMs - pacing.windowMinutes * 60000)
        let candidateQuery = doc.ref
          .collection('recipients')
          .where('runsDone', '==', campaign.currentRun - 1)
          .orderBy(FieldPath.documentId())
        if (campaign.recipientCursor) candidateQuery = candidateQuery.startAfter(campaign.recipientCursor)
        const candidates = (await tx.get(candidateQuery.limit(1))).docs
        if (!candidates.length) {
          const waiting = (
            await tx.get(doc.ref.collection('recipients').where('status', '==', 'sending').limit(1))
          ).size
          if (waiting) {
            hold(10, 'awaiting-report')
            continue
          }
          const finished = campaign.currentRun >= campaign.runs
          tx.update(
            doc.ref,
            finished
              ? { status: 'completed', completedAt: now(), updatedAt: now() }
              : {
                  currentRun: campaign.currentRun + 1,
                  recipientCursor: null,
                  nextRunAt: new Date(atMs + campaign.runGapHours * 3600000).toISOString(),
                  updatedAt: now()
                }
          )
          tx.create(audit.doc(), {
            action: finished ? 'campaign-completed' : 'run-completed',
            campaignId: doc.id,
            run: campaign.currentRun,
            actor: 'worker',
            at: now()
          })
          return { wait: 1, reason: finished ? 'completed' : 'run-completed' }
        }
        if (!withinHours(atMs, pacing)) {
          hold(60, 'outside-hours')
          continue
        }
        if (sentToday >= Math.min(pacing.dailyLimit, SMS_DAILY_LIMIT_MAX)) {
          hold(60, 'daily-limit')
          continue
        }
        if (recent.length >= pacing.maxMessages) {
          hold((recent[0].t + pacing.windowMinutes * 60000 - atMs) / 1000, 'window-limit')
          continue
        }
        for (const recipient of candidates) {
          const contact = await tx.get(contacts.doc(recipient.get('contactId')))
          const suppression = contact.exists
            ? await tx.get(suppressions.doc(phoneKey(contact.get('phone'))))
            : null
          const blocked = !contact.exists
            ? 'missing-contact'
            : eligibility(contact.data(), suppression.exists)
          if (blocked) {
            tx.update(recipient.ref, {
              status: 'skipped',
              skipReason: blocked,
              runsDone: campaign.runs
            })
            tx.update(doc.ref, {
              recipientCursor: recipient.id,
              skippedCount: (campaign.skippedCount || 0) + 1,
              updatedAt: now()
            })
            return { wait: 0, reason: 'skipped' }
          }
          if (!withinHours(atMs, pacing, recipient.get('timeZone') || pacing.timeZone)) {
            hold(60, 'recipient-hours')
            continue
          }
          const index =
            (recipient.get('variantIndex') + campaign.currentRun - 1) % campaign.variants.length
          const text = renderMessage(
            campaign.variants[index],
            { name: recipient.get('name') },
            campaign.footer
          )
          const segments = smsSegments(text).segments
          if (segments > pacing.maxSegments)
            throw new SmsError(
              'A message exceeds the segment window limit. End and revise this campaign.',
              409
            )
          const used = recent.reduce((n, r) => n + r.s, 0)
          if (used + segments > pacing.maxSegments) {
            hold(
              ((recent[0]?.t ?? atMs) + pacing.windowMinutes * 60000 - atMs) / 1000,
              'segment-limit'
            )
            break
          }
          const daySegments = state.day === today ? state.segments || 0 : 0
          if (daySegments + segments > SMS_DAILY_LIMIT_MAX) {
            hold(60, 'daily-segment-limit')
            continue
          }
          const claimId = randomUUID()
          tx.update(recipient.ref, {
            status: 'sending',
            claimId,
            message: text,
            segments,
            claimedAt: now(),
            leaseUntil: new Date(atMs + LEASE_MS).toISOString()
          })
          tx.set(rateRef, {
            ...state,
            day: today,
            count: sentToday + 1,
            segments: daySegments + segments,
            recent: [
              ...(state.recent || []).filter((r) => r.t > atMs - 86400000),
              { t: atMs, s: segments }
            ],
            inFlight: {
              campaignId: doc.id,
              recipientId: recipient.id,
              claimId,
              until: new Date(atMs + LEASE_MS).toISOString()
            },
            nextAt: new Date(
              atMs + between(pacing.minDelaySeconds, pacing.maxDelaySeconds) * 1000
            ).toISOString(),
            updatedAt: now()
          })
          return {
            message: {
              campaignId: doc.id,
              recipientId: recipient.id,
              claimId,
              phone: recipient.get('phone'),
              text
            }
          }
        }
      }
      return { wait, reason }
    })
  }
  async function report({ campaignId, recipientId, claimId, outcome, gatewayMessageId, detail }) {
    return db.runTransaction(async (tx) => {
      const campaignRef = campaigns.doc(campaignId)
      const recipientRef = campaignRef.collection('recipients').doc(recipientId)
      const recipient = await tx.get(recipientRef)
      const campaign = await tx.get(campaignRef)
      const rate = await tx.get(rateRef)
      if (
        recipient.exists &&
        recipient.get('status') !== 'sending' &&
        recipient.get('claimId') === claimId &&
        recipient.get('reportedOutcome') === outcome &&
        recipient.get('gatewayMessageId') === (gatewayMessageId || '') &&
        recipient.get('detail') === (detail || '')
      )
        return { ok: true }
      if (
        !recipient.exists ||
        !campaign.exists ||
        recipient.get('status') !== 'sending' ||
        recipient.get('claimId') !== claimId
      )
        throw new SmsError('This send claim is no longer current.', 409)
      const failed = outcome !== 'accepted'
      const failures = failed ? (rate.get('consecutiveFailures') || 0) + 1 : 0
      const counter = { accepted: 'sentCount', rejected: 'failedCount', unknown: 'unknownCount' }[
        outcome
      ]
      tx.update(recipientRef, {
        status: { accepted: 'sent', rejected: 'rejected', unknown: 'unknown' }[outcome],
        runsDone: outcome === 'unknown' ? campaign.get('runs') : campaign.get('currentRun'),
        reportedAt: now(),
        reportedOutcome: outcome,
        gatewayMessageId: gatewayMessageId || '',
        detail: detail || ''
      })
      const stop =
        campaign.get('status') === 'running' && (outcome === 'unknown' || failures >= FAILURE_LIMIT)
      tx.update(campaignRef, {
        recipientCursor: recipient.id,
        [counter]: (campaign.get(counter) || 0) + 1,
        lastSentAt: outcome === 'accepted' ? now() : campaign.get('lastSentAt') || '',
        ...(stop
          ? {
              status: 'paused',
              pauseReason:
                outcome === 'unknown'
                  ? 'The gateway did not confirm a send. Check the phone, then resume.'
                  : `Auto-paused after ${FAILURE_LIMIT} consecutive gateway failures.`
            }
          : {}),
        updatedAt: now()
      })
      tx.set(rateRef, {
        ...(rate.exists ? rate.data() : {}),
        consecutiveFailures: failures,
        ...(rate.get('inFlight.claimId') === claimId ? { inFlight: null } : {})
      })
      return { ok: true }
    })
  }
  async function authorize({ campaignId, recipientId, claimId }, atMs) {
    return db.runTransaction(async (tx) => {
      const campaignRef = campaigns.doc(campaignId)
      const recipientRef = campaignRef.collection('recipients').doc(recipientId)
      const campaign = await tx.get(campaignRef)
      const recipient = await tx.get(recipientRef)
      const control = await tx.get(controlRef)
      const rate = await tx.get(rateRef)
      if (
        !campaign.exists ||
        recipient.get('status') !== 'sending' ||
        recipient.get('claimId') !== claimId ||
        rate.get('inFlight.claimId') !== claimId ||
        Date.parse(recipient.get('leaseUntil')) <= atMs
      )
        throw new SmsError('This send claim is no longer current.', 409)
      const contact = await tx.get(contacts.doc(recipient.get('contactId')))
      const suppression = await tx.get(suppressions.doc(phoneKey(recipient.get('phone'))))
      const blocked = !contact.exists
        ? 'missing-contact'
        : contact.get('phone') !== recipient.get('phone')
          ? 'changed-number'
          : eligibility(contact.data(), suppression.exists)
      const allowed =
        !blocked &&
        control.get('paused') !== true &&
        campaign.get('status') === 'running' &&
        withinHours(atMs, campaign.get('pacing')) &&
        withinHours(
          atMs,
          campaign.get('pacing'),
          recipient.get('timeZone') || campaign.get('pacing.timeZone')
        )
      if (allowed) return { allowed: true }
      tx.update(recipientRef, {
        status: blocked ? 'skipped' : 'pending',
        ...(blocked ? { skipReason: blocked, runsDone: campaign.get('runs') } : {})
      })
      if (blocked)
        tx.update(campaignRef, {
          recipientCursor: recipient.id,
          skippedCount: (campaign.get('skippedCount') || 0) + 1,
          updatedAt: now()
        })
      tx.set(rateRef, { ...rate.data(), inFlight: null })
      return { allowed: false }
    })
  }
  async function launch(id, uid) {
    const ref = campaigns.doc(id)
    await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref)
      const control = await tx.get(controlRef)
      if (!snapshot.exists) throw new SmsError('Campaign not found.', 404)
      if (control.get('paused') === true)
        throw new SmsError('The emergency pause is active. Clear it before launching.', 409)
      const current = snapshot.get('status')
      if (!['dry-run-complete', 'launching'].includes(current))
        throw new SmsError(`Cannot launch a ${current} campaign.`, 409)
      if (!(snapshot.get('eligibleCount') > 0)) throw new SmsError('No eligible recipients.', 409)
      validateCampaign(snapshot.data())
      if (!snapshot.get('runs') || !snapshot.get('runGapHours'))
        throw new SmsError(
          'This review predates live sequences. Save a new review before launching.',
          409
        )
      if (current === 'dry-run-complete') {
        tx.update(ref, {
          status: 'launching',
          mode: 'live',
          launchedBy: uid,
          launchedAt: now(),
          updatedAt: now()
        })
        tx.create(audit.doc(), { action: 'launch', campaignId: id, actor: uid, at: now() })
      }
    })
    // Conversion is resumable: a retried launch only touches recipients still marked preview-only.
    for (;;) {
      const page = await ref
        .collection('recipients')
        .where('status', '==', 'preview-only')
        .limit(400)
        .get()
      if (!page.size) break
      const batch = db.batch()
      page.docs.forEach((doc) => batch.update(doc.ref, { status: 'pending', runsDone: 0 }))
      await batch.commit()
    }
    await db.runTransaction(async (tx) => {
      const snapshot = await tx.get(ref)
      if (snapshot.get('status') !== 'launching')
        throw new SmsError('Campaign changed while launching.', 409)
      const running = await tx.get(campaigns.where('status', '==', 'running').limit(10))
      if (running.size >= 10)
        throw new SmsError(
          'Ten sequences are already running. Pause or end one before retrying launch.',
          409
        )
      tx.update(ref, {
        status: 'running',
        mode: 'live',
        currentRun: 1,
        recipientCursor: null,
        nextRunAt: snapshot.get('startsAt'),
        sentCount: 0,
        failedCount: 0,
        skippedCount: 0,
        unknownCount: 0,
        pauseReason: '',
        updatedAt: now()
      })
    })
  }
  return {
    claim,
    report,
    authorize,
    launch,
    plan,
    suppress,
    summary: async () => {
      const [campaignList, inboxList, worker, rate, activeLists] = await Promise.all([
        campaigns.orderBy('createdAt', 'desc').limit(50).get(),
        inbox.orderBy('receivedAt', 'desc').limit(100).get(),
        status.get(),
        rateRef.get(),
        Promise.all(
          ['running', 'paused', 'launching'].map((state) =>
            campaigns.where('status', '==', state).limit(50).get()
          )
        )
      ])
      return {
        campaigns: [
          ...new Map(
            [...campaignList.docs, ...activeLists.flatMap((list) => list.docs)].map((doc) => [
              doc.id,
              unpack(doc)
            ])
          ).values()
        ].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
        inbox: inboxList.docs.map(unpack),
        worker: unpack(worker),
        rate: rate.exists
          ? { day: rate.get('day'), count: rate.get('count'), nextAt: rate.get('nextAt') }
          : null
      }
    },
    listContacts: async (cursor) => {
      let query = contacts.orderBy(FieldPath.documentId()).limit(501)
      if (cursor) query = query.startAfter(cursor)
      const snapshot = await query.get()
      const list = snapshot.docs.slice(0, 500).map(unpack)
      return { contacts: list, nextCursor: snapshot.size > 500 ? list[list.length - 1].id : null }
    },
    importChunk: async (importId, chunk, rows, uid) => {
      const result = []
      const chunkRef = root
        .collection('imports')
        .doc(importId)
        .collection('chunks')
        .doc(String(chunk))
      const checksum = digest(rows)
      const savedResult = await db.runTransaction(async (tx) => {
        const existing = await tx.get(chunkRef)
        if (existing.exists && existing.get('checksum') !== checksum)
          throw new SmsError('This import chunk was already saved with different rows.', 409)
        if (existing.exists && Array.isArray(existing.get('result'))) return existing.get('result')
        if (!existing.exists)
          tx.create(chunkRef, { checksum, status: 'building', actor: uid, createdAt: now() })
        return null
      })
      if (savedResult !== null) return savedResult
      // Each row is independently idempotent; an interrupted chunk can be retried safely.
      for (const row of rows) {
        const id = phoneKey(row.phone)
        const outcome = await db.runTransaction(async (tx) => {
          const ref = contacts.doc(id)
          const snapshot = await tx.get(ref)
          const suppression = await tx.get(suppressions.doc(id))
          const receipt = root
            .collection('imports')
            .doc(importId)
            .collection('rows')
            .doc(`${chunk}-${row.row}`)
          const saved = await tx.get(receipt)
          if (saved.exists) {
            if (saved.get('checksum') !== digest(row))
              throw new SmsError('An import row changed after saving.', 409)
            return saved.get('outcome')
          }
          const previous = snapshot.data()
          const withdrawn =
            suppression.exists ||
            previous?.suppressed === true ||
            previous?.consent?.status === 'withdrawn' ||
            row.consent.status === 'withdrawn'
          const consent = withdrawn
            ? {
                status: 'withdrawn',
                evidence: previous?.consent?.evidence || row.consent.evidence,
                withdrawnAt: previous?.consent?.withdrawnAt || now()
              }
            : previous?.consent?.status === 'express'
              ? previous.consent
              : { ...row.consent, reviewedAt: now(), reviewedBy: uid }
          const sources = [...new Set([...(previous?.sources || []), row.source])]
          if (sources.length > 100)
            throw new SmsError(
              'This contact has too many sources; review it before importing.',
              409
            )
          tx.set(ref, {
            phone: row.phone,
            name: previous?.name || row.name,
            timeZone: previous?.timeZone || row.timeZone,
            sources,
            tags: [...new Set([...(previous?.tags || []), ...row.tags])],
            consent,
            suppressed: withdrawn,
            createdAt: previous?.createdAt || now(),
            updatedAt: now()
          })
          if (withdrawn && !suppression.exists)
            tx.create(suppressions.doc(id), {
              phone: row.phone,
              reason: 'imported-withdrawal',
              createdAt: now(),
              createdBy: uid
            })
          const outcome = {
            row: row.row,
            id,
            action: snapshot.exists ? 'merged' : 'created',
            suppressed: withdrawn,
            nameConflict: !!previous?.name && !!row.name && previous.name !== row.name
          }
          tx.create(receipt, { checksum: digest(row), outcome })
          tx.create(audit.doc(), {
            action: 'import-contact',
            contactId: id,
            actor: uid,
            at: now(),
            importId,
            source: row.source,
            consent: row.consent
          })
          return outcome
        })
        result.push(outcome)
      }
      await chunkRef.set({ checksum, result, status: 'complete', completedAt: now(), actor: uid })
      return result
    },
    reviewConsent: async (id, consent, uid) => {
      await db.runTransaction(async (tx) => {
        const ref = contacts.doc(id)
        const contact = await tx.get(ref)
        const suppression = await tx.get(suppressions.doc(id))
        if (!contact.exists) throw new SmsError('Contact not found.', 404)
        if (suppression.exists || contact.get('consent.status') === 'withdrawn')
          throw new SmsError(
            'Withdrawals cannot be cleared here. Obtain and separately verify new consent.',
            409
          )
        tx.update(ref, {
          consent: { ...consent, reviewedBy: uid, reviewedAt: now() },
          updatedAt: now()
        })
        tx.create(audit.doc(), {
          action: 'review-consent',
          actor: uid,
          contactId: id,
          at: now(),
          consent
        })
      })
    },
    firebaseCandidates: async (source) => {
      const snapshot = await db.collection(source).limit(5001).get()
      if (snapshot.size > 5000)
        throw new SmsError('This source exceeds 5,000 records. Use smaller source imports.', 409)
      return snapshot.docs.map((doc) => {
        const data = doc.data()
        const rawTags = data.roles?.applicant_types ?? data.applicant_types ?? []
        if (!Array.isArray(rawTags) && typeof rawTags !== 'string')
          throw new SmsError(
            `${source}/${doc.id}: applicant types must be text or an array. Review this source record before importing.`
          )
        const tags = (Array.isArray(rawTags) ? rawTags : [rawTags])
          .filter((tag) => typeof tag === 'string' && tag.trim())
          .map((tag) => tag.trim())
          .slice(0, 20)
        const raw =
          data.contact?.phone ||
          data.contact?.phone_raw ||
          data.phone ||
          data.formatted_phone ||
          data.phone_raw ||
          ''
        const phone = normalizePhone(String(raw))
        let consent = { status: 'unknown', evidence: '', consentedAt: '' }
        if (data.sms_consent?.withdrawn_at || data.sms_consent?.opted_in === false)
          consent.status = 'withdrawn'
        else if (
          data.sms_consent?.opted_in === true &&
          data.sms_consent?.consent_version &&
          data.sms_consent?.consented_at
        ) {
          try {
            consent = validateConsent({
              status: 'express',
              evidence: `${source}/${doc.id}: consent version ${data.sms_consent.consent_version}`,
              consentedAt: data.sms_consent.consented_at
            })
          } catch (error) {
            if (!(error instanceof SmsError)) throw error
            consent.evidence = `Legacy consent needs review: ${error.message}`
          }
        } else if (data.sms_consent?.opted_in === true) {
          consent.evidence =
            'Legacy opt-in is missing a consent version or date. Review evidence before use.'
        }
        return {
          sourceId: doc.id,
          name: String(data.contact?.fullname || data.fullname || ''),
          phone: phone || String(raw),
          valid: !!phone,
          source,
          tags,
          timeZone: '',
          consent
        }
      })
    },
    createDryRun: async (input, id, uid, previewFingerprint) => {
      const checksum = digest(input)
      const ref = campaigns.doc(id)
      const old = await ref.get()
      if (old.exists && (old.get('checksum') !== checksum || old.get('createdBy') !== uid))
        throw new SmsError('Campaign ID already belongs to another review.', 409)
      if (old.exists && old.get('status') !== 'building') return unpack(old)
      if (old.exists && old.get('fingerprint') !== previewFingerprint)
        throw new SmsError(
          'This interrupted campaign belongs to an older preview. Cancel it and start a new dry run.',
          409
        )
      const planned = await plan(input)
      if (planned.fingerprint !== previewFingerprint)
        throw new SmsError(
          'Contacts, consent, or suppressions changed since preview. Generate and review a new preview.',
          409
        )
      const { recipients, excluded, ...summary } = planned
      const document = {
        ...summary,
        excluded,
        id,
        checksum,
        status: 'building',
        mode: 'dry-run',
        sentCount: 0,
        createdBy: uid,
        createdAt: old.get('createdAt') || now(),
        reviewedAt: now(),
        reviewId: randomUUID()
      }
      // No gateway call occurs. Building campaigns cannot be launched or mistaken for completed reviews.
      if (!old.exists) await ref.create(document)
      for (let i = 0; i < recipients.length; i += 100) {
        const batch = db.batch()
        recipients.slice(i, i + 100).forEach((r) =>
          batch.set(ref.collection('recipients').doc(r.contactId), {
            ...r,
            status: 'preview-only'
          })
        )
        await batch.commit()
      }
      document.status = 'dry-run-complete'
      await db.runTransaction(async (tx) => {
        const current = await tx.get(ref)
        if (current.get('status') !== 'building')
          throw new SmsError('Campaign changed while building.', 409)
        tx.set(ref, document)
        tx.create(audit.doc(), {
          action: 'dry-run',
          campaignId: id,
          actor: uid,
          at: now(),
          eligibleCount: planned.eligibleCount,
          sentCount: 0
        })
      })
      return document
    },
    campaignDetails: async (id, cursor) => {
      const snapshot = await campaigns.doc(id).get()
      if (!snapshot.exists) throw new SmsError('Campaign not found.', 404)
      let query = snapshot.ref.collection('recipients').orderBy(FieldPath.documentId()).limit(101)
      if (cursor) query = query.startAfter(cursor)
      const recipients = await query.get()
      const page = recipients.docs.slice(0, 100).map(unpack)
      return {
        campaign: unpack(snapshot),
        recipients: page,
        nextCursor: recipients.size > 100 ? page[page.length - 1].id : null
      }
    },
    campaignAction: async (id, action, uid) => {
      await db.runTransaction(async (tx) => {
        const ref = campaigns.doc(id)
        const snapshot = await tx.get(ref)
        if (!snapshot.exists) throw new SmsError('Campaign not found.', 404)
        const current = snapshot.get('status')
        const live = snapshot.get('mode') === 'live'
        const transitions = {
          pause: live ? { running: 'paused' } : { 'dry-run-complete': 'paused' },
          resume: live ? { paused: 'running' } : { paused: 'dry-run-complete' },
          cancel: {
            building: 'cancelled',
            paused: 'cancelled',
            'dry-run-complete': 'cancelled',
            launching: 'cancelled',
            running: 'cancelled'
          }
        }
        const next = transitions[action]?.[current]
        if (!next) throw new SmsError(`Cannot ${action} a ${current} campaign.`, 409)
        tx.update(ref, {
          status: next,
          updatedAt: now(),
          ...(action === 'resume' ? { pauseReason: '' } : {})
        })
        tx.create(audit.doc(), { action, campaignId: id, actor: uid, at: now() })
      })
    },
    emergencyPause: async (uid) => {
      await controlRef.set({ paused: true, pausedBy: uid, pausedAt: now() })
      await audit.add({ action: 'emergency-pause', actor: uid, at: now() })
    },
    clearEmergencyPause: async (uid) => {
      await controlRef.set({ paused: false, clearedBy: uid, clearedAt: now() })
      await audit.add({ action: 'emergency-pause-cleared', actor: uid, at: now() })
    },
    control: async () => unpack(await controlRef.get()),
    heartbeat: async (data) => status.set({ ...data, checkedAt: now() }),
    recordWebhook: async (event) => {
      const ref = root.collection('events').doc(event.key)
      await db.runTransaction(async (tx) => {
        if ((await tx.get(ref)).exists) return
        const contactRef = contacts.doc(phoneKey(event.phone || 'status'))
        const contact = event.phone ? await tx.get(contactRef) : null
        const suppressionRef = event.phone ? suppressions.doc(phoneKey(event.phone)) : null
        const suppression = suppressionRef ? await tx.get(suppressionRef) : null
        tx.create(ref, event)
        if (event.type === 'sms:received') {
          tx.create(inbox.doc(event.key), {
            ...event,
            status: !event.phone
              ? 'non-addressable-needs-review'
              : event.keyword === 'STOP'
                ? 'suppressed'
                : 'needs-review',
            replyDraft: event.replyDraft || '',
            receivedAt: event.receivedAt,
            recordedAt: now()
          })
          if (event.keyword === 'STOP' && event.phone) {
            if (!suppression.exists)
              tx.create(suppressionRef, {
                phone: event.phone,
                reason: 'inbound-STOP',
                createdAt: now(),
                createdBy: 'gateway'
              })
            if (contact.exists)
              tx.update(contactRef, {
                suppressed: true,
                'consent.status': 'withdrawn',
                'consent.withdrawnAt': now(),
                updatedAt: now()
              })
          }
        }
      })
    },
    reviewInbox: async (id, draft, uid) => {
      const ref = inbox.doc(id)
      await db.runTransaction(async (tx) => {
        const snapshot = await tx.get(ref)
        if (!snapshot.exists) throw new SmsError('Inbox entry not found.', 404)
        tx.update(ref, {
          replyDraft: draft,
          reviewedBy: uid,
          reviewedAt: now(),
          status: 'reviewed-not-sent'
        })
        tx.create(audit.doc(), { action: 'review-reply', inboxId: id, actor: uid, at: now() })
      })
    }
  }
}
