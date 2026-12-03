import { createHash, randomUUID } from 'node:crypto'
import { FieldPath } from 'firebase-admin/firestore'
import { SmsError, normalizePhone, validateConsent, planCampaign } from './sms-policy.js'

export const phoneKey = (phone) => createHash('sha256').update(phone).digest('hex')
const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const now = () => new Date().toISOString()
const unpack = (snapshot) => (snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null)

export function createSmsStore(db) {
  const root = db.collection('sms_desk').doc('reunion')
  const contacts = root.collection('contacts')
  const suppressions = root.collection('suppressions')
  const campaigns = root.collection('campaigns')
  const inbox = root.collection('inbox')
  const audit = root.collection('audit')
  const status = root.collection('system').doc('worker')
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
  return {
    plan,
    suppress,
    summary: async () => {
      const [campaignList, inboxList, worker] = await Promise.all([
        campaigns.orderBy('createdAt', 'desc').limit(50).get(),
        inbox.orderBy('receivedAt', 'desc').limit(100).get(),
        status.get()
      ])
      return {
        campaigns: campaignList.docs.map(unpack),
        inbox: inboxList.docs.map(unpack),
        worker: unpack(worker)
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
        const transitions = {
          pause: { 'dry-run-complete': 'paused' },
          resume: { paused: 'dry-run-complete' },
          cancel: { building: 'cancelled', paused: 'cancelled', 'dry-run-complete': 'cancelled' }
        }
        const next = transitions[action]?.[current]
        if (!next) throw new SmsError(`Cannot ${action} a ${current} campaign.`, 409)
        tx.update(ref, { status: next, updatedAt: now() })
        tx.create(audit.doc(), { action, campaignId: id, actor: uid, at: now() })
      })
    },
    emergencyPause: async (uid) => {
      await root
        .collection('system')
        .doc('control')
        .set({ paused: true, pausedBy: uid, pausedAt: now() })
      await audit.add({ action: 'emergency-pause', actor: uid, at: now() })
    },
    control: async () => unpack(await root.collection('system').doc('control').get()),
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
