import { FieldPath } from 'firebase-admin/firestore'
import { emailKey, planEmailPreview } from './email-policy.js'

export function createEmailStore(db) {
  const root = db.collection('email_desk').doc('festivall')
  const contacts = root.collection('contacts')
  const suppressions = root.collection('suppressions')
  const audit = root.collection('audit')
  return {
    async list(cursor) {
      let query = contacts.orderBy(FieldPath.documentId()).limit(501)
      if (cursor) query = query.startAfter(cursor)
      const snapshot = await query.get()
      const rows = snapshot.docs.slice(0, 500).map((doc) => ({ ...doc.data(), id: doc.id }))
      return { contacts: rows, nextCursor: snapshot.size > 500 ? rows.at(-1).id : null }
    },
    async importContact(row, uid) {
      const id = emailKey(row.email)
      return db.runTransaction(async (tx) => {
        const ref = contacts.doc(id)
        const suppressionRef = suppressions.doc(id)
        const existing = await tx.get(ref)
        const suppression = await tx.get(suppressionRef)
        const previous = existing.data() || {}
        const withdrawn =
          suppression.exists ||
          previous.suppressed === true ||
          Object.values(previous.consents || {}).some(
            (consent) => consent?.status === 'withdrawn'
          ) ||
          row.consent.status === 'withdrawn'
        const oldConsent = previous.consents?.[row.purpose]
        const nextConsent =
          oldConsent?.status === 'express' && row.consent.status === 'unknown'
            ? oldConsent
            : { ...row.consent, reviewedBy: uid, reviewedAt: new Date().toISOString() }
        const sources = [...new Set([...(previous.sources || []), row.source])]
        if (sources.length > 100) throw new Error('Contact has too many sources.')
        const now = new Date().toISOString()
        tx.set(ref, {
          email: row.email,
          name: previous.name || row.name,
          sources,
          consents: { ...previous.consents, [row.purpose]: nextConsent },
          suppressed: withdrawn,
          createdAt: previous.createdAt || now,
          updatedAt: now
        })
        if (withdrawn && !suppression.exists)
          tx.create(suppressionRef, {
            email: row.email,
            reason: 'imported withdrawal',
            at: now,
            actor: uid
          })
        tx.create(audit.doc(), {
          action: 'review-contact',
          contactId: id,
          purpose: row.purpose,
          actor: uid,
          at: now
        })
        return {
          id,
          action: existing.exists ? 'merged' : 'created',
          suppressed: withdrawn,
          nameConflict: !!previous.name && !!row.name && previous.name !== row.name
        }
      })
    },
    async suppress(email, reason, uid) {
      const id = emailKey(email)
      await db.runTransaction(async (tx) => {
        const suppressionRef = suppressions.doc(id)
        const contactRef = contacts.doc(id)
        const suppression = await tx.get(suppressionRef)
        const contact = await tx.get(contactRef)
        const at = new Date().toISOString()
        if (!suppression.exists) tx.create(suppressionRef, { email, reason, actor: uid, at })
        if (contact.exists) tx.update(contactRef, { suppressed: true, updatedAt: at })
        tx.create(audit.doc(), { action: 'suppress', contactId: id, reason, actor: uid, at })
      })
    },
    async preview(input) {
      const found = []
      const suppressed = new Set()
      for (let index = 0; index < input.contactIds.length; index += 100) {
        const ids = input.contactIds.slice(index, index + 100)
        const snapshots = await db.getAll(
          ...ids.map((id) => contacts.doc(id)),
          ...ids.map((id) => suppressions.doc(id))
        )
        snapshots.slice(0, ids.length).forEach((doc) => {
          if (doc.exists) found.push({ ...doc.data(), id: doc.id })
        })
        snapshots.slice(ids.length).forEach((doc) => {
          if (doc.exists) suppressed.add(doc.id)
        })
      }
      return planEmailPreview(input, found, suppressed)
    }
  }
}
