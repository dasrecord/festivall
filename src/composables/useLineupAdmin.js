import { ref } from 'vue'
import { writeBatch, doc } from 'firebase/firestore'

// source: { db, participantsCollection } supplied by the page that hosts the editor
export function useLineupAdmin(source) {
  const saving = ref(false)
  const saveError = ref(null)

  /**
   * Batch-update settimes and set_durations for multiple participants.
   * @param {Array<{id: string, settimes: string[], set_durations: number[]}>} updates
   */
  async function batchUpdateSettimes(updates) {
    saving.value = true
    saveError.value = null
    try {
      const batch = writeBatch(source.db)
      for (const { id, settimes, set_durations, set_types } of updates) {
        const ref = doc(source.db, source.participantsCollection, id)
        const payload = {
          settimes: settimes.map(t => new Date(t)),
          set_durations
        }
        if (set_types) payload.set_types = set_types
        batch.update(ref, payload)
      }
      await batch.commit()
    } catch (err) {
      saveError.value = err.message || 'Save failed'
      throw err
    } finally {
      saving.value = false
    }
  }

  return { saving, saveError, batchUpdateSettimes }
}
