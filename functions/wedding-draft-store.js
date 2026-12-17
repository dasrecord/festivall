export function createWeddingDraftStore(db) {
  const drafts = db.collection('wedding_drafts')
  return {
    find: async (code) => {
      const snapshot = await drafts.doc(code).get()
      return snapshot.exists ? snapshot.data() : null
    },
    create: async (code, data) => {
      await drafts.doc(code).create(data)
    },
    update: async (code, data) => {
      await drafts.doc(code).update(data)
    }
  }
}
