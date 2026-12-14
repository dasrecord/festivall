import { ref } from 'vue'
import { doc, getDoc, setDoc } from 'firebase/firestore'

// Publish state lives in one document so public pages and the admin toggle read the same value.
const SETTINGS_COLLECTION = 'settings'
const LINEUP_DOC = 'lineup'

// db is the Firestore instance for the event's data project
export function useLineupPublishState(db) {
  const published = ref(false)
  const publishError = ref(null)
  const publishing = ref(false)

  const lineupDocRef = () => doc(db, SETTINGS_COLLECTION, LINEUP_DOC)

  async function loadPublished() {
    publishError.value = null
    try {
      const snap = await getDoc(lineupDocRef())
      published.value = snap.exists() && snap.data().published === true
    } catch (err) {
      publishError.value = err.message
    }
    return published.value
  }

  async function setPublished(value) {
    publishing.value = true
    publishError.value = null
    try {
      await setDoc(lineupDocRef(), { published: value, updated_at: new Date() }, { merge: true })
      published.value = value
    } catch (err) {
      publishError.value = err.message
    } finally {
      publishing.value = false
    }
    return published.value
  }

  return { published, publishing, publishError, loadPublished, setPublished }
}
