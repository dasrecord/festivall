import { randomUUID } from 'node:crypto'

export function createLivestreamStore(db) {
  const streams = db.collection('livestream_intakes')
  return {
    findStream: async (id) => {
      const snapshot = await streams.doc(id).get()
      return snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null
    },
    listStreams: async () => {
      const snapshot = await streams.orderBy('date', 'desc').get()
      return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
    },
    createStream: async (data, uid) => {
      const stream = {
        ...data,
        id: randomUUID(),
        open: true,
        createdBy: uid,
        createdAt: new Date().toISOString()
      }
      await streams.doc(stream.id).create(stream)
      return stream
    },
    setOpen: async (id, open) =>
      db.runTransaction(async (transaction) => {
        const ref = streams.doc(id)
        if (!(await transaction.get(ref)).exists) return false
        transaction.update(ref, { open })
        return true
      }),
    submitArtist: async (id, submissionId, data) =>
      db.runTransaction(async (transaction) => {
        const ref = streams.doc(id)
        const stream = await transaction.get(ref)
        if (!stream.exists || !stream.get('open')) return false
        const artistRef = ref.collection('artists').doc(submissionId)
        const existing = await transaction.get(artistRef)
        // Repeating a request after a lost response must not duplicate or overwrite an entry.
        if (
          existing.exists &&
          Object.entries(data).some(
            ([key, value]) => JSON.stringify(existing.get(key)) !== JSON.stringify(value)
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
        if (!existing.exists)
          transaction.create(artistRef, { ...data, submittedAt: new Date().toISOString() })
        return true
      }),
    listArtists: async (id) => {
      const snapshot = await streams.doc(id).collection('artists').orderBy('submittedAt').get()
      return snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
    }
  }
}
