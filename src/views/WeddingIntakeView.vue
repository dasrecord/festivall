<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { useHead } from '@vueuse/head'
import { festivall_db } from '@/firebase.js'
import { estimateWeddingGig, WEDDING_RATES } from '../../functions/wedding-pricing.js'

useHead({
  title: 'Wedding Bookings — Festivall | Festivall',
  meta: [
    {
      name: 'description',
      content:
        'Book Festivall wedding: DJ, MC, ceremony and cocktail audio, lighting, and a flipbook keepsake station.'
    }
  ]
})

const SERVICE_OPTIONS = [
  {
    value: 'dj',
    label: 'DJ / music',
    description:
      'Skillful and experienced DJs mix your wedding music at the perfect energy level for every phase of the event.'
  },
  {
    value: 'mc',
    label: 'MC / hosting',
    description:
      'Introductions, toasts, and announcements, plus cues that keep the timeline on schedule.'
  },
  {
    value: 'ceremony',
    label: 'Ceremony audio',
    description:
      'Speakers and wired microphones set up for the vows, readings, and processional, so every guest can hear clearly.'
  },
  {
    value: 'cocktail',
    label: 'Cocktail hour audio',
    description:
      'Separate background music for cocktail hour, on its own setup, so the DJ set can start fresh when the reception begins.'
  },
  {
    value: 'lighting',
    label: 'Lighting',
    description:
      'LED wash lights in colour, set around the room to set the mood for the reception and dance floor.'
  },
  {
    value: 'flipbook',
    label: 'Flipbook keepsake station',
    description:
      'Guests step up to a video capture station and record a short clip. The app turns the best moments into a printed paper flipbook they take home as a keepsake of the night.'
  },
  {
    value: 'masteredMix',
    label: 'Mastered wedding mix file',
    description:
      'Your full wedding music set, mixed and mastered into a single high-quality file you keep, so the night can be replayed for years.'
  },
  {
    value: 'livestream',
    label: 'Livestream of the ceremony',
    description: 'The ceremony streamed live for family and friends who cannot attend in person.'
  },
  {
    value: 'photo',
    label: 'Photo / video',
    description:
      'Photo and video coverage is quoted separately. Tell us what you need and we will connect you with the right people.'
  }
]

const MUSIC_CATEGORIES = [
  { key: 'bridalPartyEntrance', label: 'Bridal party entrance' },
  { key: 'groomsPartyEntrance', label: 'Grooms party entrance' },
  { key: 'extendedFamilyEntrance', label: 'Extended family entrance' },
  { key: 'brideGroomEntrance', label: 'Bride & groom entrance' },
  { key: 'firstDance', label: 'First dance' },
  { key: 'fatherDaughterDance', label: 'Father daughter dance' },
  { key: 'motherSonDance', label: 'Mother son dance' },
  { key: 'danceFloorOpener', label: 'Dance floor opener' },
  { key: 'bouquetToss', label: 'Bouquet toss' },
  { key: 'garterToss', label: 'Garter toss' },
  { key: 'specialRequest1', label: 'Special request #1' },
  { key: 'specialRequest2', label: 'Special request #2' },
  { key: 'specialRequest3', label: 'Special request #3' },
  { key: 'closingSong', label: 'Closing song' }
]

const form = reactive({
  coupleNames: '',
  contactName: '',
  email: '',
  phone: '',
  preferredContact: 'email',
  weddingDate: '',
  venueName: '',
  venueCity: '',
  venueAddress: '',
  setting: 'indoor',
  guestCount: '',
  hours: WEDDING_RATES.baseHours,
  cocktailHours: 1,
  ceremonyTime: '',
  receptionStart: '',
  receptionEnd: '',
  services: [] as string[],
  hasPower: 'yes',
  hasWall: 'yes',
  distanceKm: 109,
  mustPlays: Array.from({ length: 5 }, () => ({ track: '', link: '' })) as {
    track: string
    link: string
  }[],
  doNotPlays: [''] as string[],
  genres: [] as string[],
  subgenres: [] as string[],
  musicStyles: '',
  familyRequests: '',
  mcNotes: '',
  budget: '',
  referral: '',
  notes: '',
  website: '' // honeypot, hidden from humans
})

const songs = reactive<Record<string, { track: string; link: string }>>(
  Object.fromEntries(MUSIC_CATEGORIES.map((c) => [c.key, { track: '', link: '' }]))
)

const GENRE_OPTIONS = [
  'Pop',
  'Top 40 / current hits',
  'Hip-hop & R&B',
  'Rock',
  'Country',
  'Latin',
  'Throwbacks (60s to 2000s)',
  'Dance & electronic',
  'Jazz & classics',
  'Other / world'
]

const ELECTRONIC_SUBGENRE_OPTIONS = [
  'House',
  'Trance',
  'Disco',
  'Funk & soul',
  'UK garage',
  'Drum & bass',
  'Future bass',
  'Dubstep',
  'Trap'
]

const estimate = computed(() =>
  estimateWeddingGig({
    hours: Number(form.hours),
    cocktailHours: Number(form.cocktailHours),
    services: form.services,
    distanceKm: Number(form.distanceKm)
  })
)

const submitting = ref(false)
const submitted = ref(false)
const error = ref('')
const requiredMissing = computed(() => {
  const missing: string[] = []
  if (!form.contactName.trim()) missing.push('your name')
  if (!form.email.trim()) missing.push('email')
  if (!form.weddingDate) missing.push('wedding date')
  if (!form.venueCity.trim()) missing.push('venue city')
  if (!form.services.length) missing.push('at least one service')
  return missing
})

function toggleIn(list: string[], value: string) {
  const index = list.indexOf(value)
  if (index === -1) list.push(value)
  else list.splice(index, 1)
}

function toggleService(value: string) {
  toggleIn(form.services, value)
}

function addDoNotPlay() {
  form.doNotPlays.push('')
}

function removeDoNotPlay(index: number) {
  form.doNotPlays.splice(index, 1)
  if (!form.doNotPlays.length) form.doNotPlays.push('')
}

async function submit() {
  error.value = ''
  if (form.website) {
    submitted.value = true
    return
  }
  if (requiredMissing.value.length) {
    error.value = `Please add: ${requiredMissing.value.join(', ')}.`
    return
  }
  submitting.value = true
  try {
    const answers: Record<string, unknown> = { ...form }
    delete answers.website
    answers.mustPlays = form.mustPlays
      .map((m) => ({ track: m.track.trim(), link: m.link.trim() }))
      .filter((m) => m.track || m.link)
    answers.doNotPlays = form.doNotPlays.map((s) => s.trim()).filter(Boolean)
    if (!form.services.includes('cocktail')) delete answers.cocktailHours
    const songList = MUSIC_CATEGORIES.flatMap((c) => {
      const entry = songs[c.key]
      const track = entry.track.trim()
      const link = entry.link.trim()
      return track || link ? [{ category: c.key, track, link }] : []
    })
    await addDoc(collection(festivall_db, 'wedding_inquiries'), {
      ...answers,
      services: [...form.services],
      songs: songList,
      estimate: estimate.value,
      status: 'new',
      source: 'website',
      createdAt: serverTimestamp()
    })
    submitted.value = true
  } catch (cause) {
    console.error('Unable to submit wedding inquiry:', cause)
    error.value =
      'Something went wrong sending your request. Please try again or email us directly.'
  } finally {
    submitting.value = false
  }
}

const draftEmail = ref('')
const draftCode = ref('')
const draftMessage = ref('')
const draftError = ref('')
const draftBusy = ref(false)
const draftOpen = ref(false)
const flipbookOpen = ref(false)
const flipbookPlaying = ref(false)
function toggleFlipbook() {
  flipbookOpen.value = !flipbookOpen.value
  flipbookPlaying.value = false
}
const resumeCode = ref('')
const resumeEmail = ref('')

function draftPayload() {
  const draft: Record<string, unknown> = { ...form }
  delete draft.website
  draft.songs = Object.fromEntries(
    MUSIC_CATEGORIES.map((c) => [c.key, { track: songs[c.key].track, link: songs[c.key].link }])
  )
  return draft
}

function applyDraft(draft: Record<string, unknown>) {
  const target = form as Record<string, unknown>
  for (const key of Object.keys(form)) {
    if (key === 'website' || !(key in draft)) continue
    const value = draft[key]
    const current = target[key]
    if (typeof value === typeof current && Array.isArray(value) === Array.isArray(current)) {
      target[key] = value
    }
  }
  const savedMustPlays = draft.mustPlays
  if (Array.isArray(savedMustPlays)) {
    form.mustPlays = Array.from({ length: 5 }, (_, i) => {
      const saved: unknown = savedMustPlays[i]
      if (typeof saved === 'string') return { track: saved, link: '' }
      if (saved && typeof saved === 'object') {
        const entry = saved as { track?: unknown; link?: unknown }
        return { track: String(entry.track ?? ''), link: String(entry.link ?? '') }
      }
      return { track: '', link: '' }
    })
  }
  const savedSongs = draft.songs as Record<string, { track?: unknown; link?: unknown }> | undefined
  if (savedSongs && typeof savedSongs === 'object') {
    for (const c of MUSIC_CATEGORIES) {
      const entry = savedSongs[c.key]
      if (entry) songs[c.key] = { track: String(entry.track ?? ''), link: String(entry.link ?? '') }
    }
  }
}

async function postDraft(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}

async function saveProgress() {
  draftOpen.value = true
  draftError.value = ''
  draftMessage.value = ''
  const email = (draftEmail.value || form.email).trim()
  if (!email) {
    draftError.value = 'Add an email address to save your progress.'
    return
  }
  draftBusy.value = true
  try {
    const data = await postDraft('/api/wedding-draft/save', {
      code: draftCode.value || undefined,
      email,
      draft: draftPayload()
    })
    draftCode.value = data.code
    draftMessage.value = data.updated
      ? 'Progress saved. Your code is unchanged.'
      : `We emailed your save code to ${email}. It works for 30 days.`
  } catch (cause) {
    draftError.value = cause instanceof Error ? cause.message : 'Could not save your progress.'
  } finally {
    draftBusy.value = false
  }
}

async function resumeProgress() {
  draftOpen.value = true
  draftError.value = ''
  draftMessage.value = ''
  const code = resumeCode.value.trim().toLowerCase()
  const email = resumeEmail.value.trim()
  if (!code || !email) {
    draftError.value = 'Enter your save code and the email it was sent to.'
    return
  }
  draftBusy.value = true
  try {
    const data = await postDraft('/api/wedding-draft/load', { code, email })
    applyDraft(data.draft)
    draftCode.value = code
    draftMessage.value = 'Your saved answers are loaded. Review them, then send your request.'
  } catch (cause) {
    draftError.value = cause instanceof Error ? cause.message : 'Could not load your progress.'
  } finally {
    draftBusy.value = false
  }
}
</script>

<template>
  <main class="wedding-intake">
    <header>
      <img class="brand-mark" src="/festivall_emblem_black.png" alt="" aria-hidden="true" />
      <p class="eyebrow">Festivall · Weddings</p>
      <h1>Book your wedding music</h1>
      <p>
        Tell us about the day and we'll send a quote. The estimate below updates as you fill in the
        form. Final pricing is confirmed after we talk.
      </p>
    </header>

    <div v-if="submitted" class="notice notice--success" role="status">
      Thank you. Your wedding inquiry was received, and we'll be in touch soon.
    </div>

    <form v-else @submit.prevent="submit" novalidate>
      <section>
        <h2>About you</h2>
        <label>Couple names<input v-model="form.coupleNames" type="text" /></label>
        <label>Your name *<input v-model="form.contactName" type="text" required /></label>
        <label>Email *<input v-model="form.email" type="email" required /></label>
        <label>Phone<input v-model="form.phone" type="tel" /></label>
        <label>
          Preferred contact
          <select v-model="form.preferredContact">
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="text">Text</option>
          </select>
        </label>
      </section>

      <section>
        <h2>The day</h2>
        <label>Wedding date *<input v-model="form.weddingDate" type="date" required /></label>
        <label>Venue name<input v-model="form.venueName" type="text" /></label>
        <label>Venue city / town *<input v-model="form.venueCity" type="text" required /></label>
        <label>Venue address<input v-model="form.venueAddress" type="text" /></label>
        <label>
          Setting
          <select v-model="form.setting">
            <option value="indoor">Indoor</option>
            <option value="outdoor">Outdoor</option>
            <option value="both">Both (ceremony outdoor, reception indoor)</option>
          </select>
        </label>
        <label
          >Approximate guest count<input v-model="form.guestCount" type="number" min="0"
        /></label>
        <label>Ceremony time<input v-model="form.ceremonyTime" type="time" /></label>
        <label>Reception start<input v-model="form.receptionStart" type="time" /></label>
        <label>Reception end<input v-model="form.receptionEnd" type="time" /></label>
        <label>
          Reception hours of service needed
          <input v-model="form.hours" type="number" min="1" step="0.5" />
        </label>
        <label v-if="form.services.includes('cocktail')">
          Cocktail hour length (hours)
          <input v-model="form.cocktailHours" type="number" min="0" step="0.5" />
          <span class="hint">
            Cocktail hour starts before the reception, so it is billed as time on the clock.
          </span>
        </label>
        <label>
          Approximate distance from our base (km, one way)
          <input v-model="form.distanceKm" type="number" min="0" />
        </label>
      </section>

      <section>
        <h2>Services *</h2>
        <div class="service-grid">
          <div
            v-for="option in SERVICE_OPTIONS"
            :key="option.value"
            class="service-card"
            :class="{
              selected: form.services.includes(option.value),
              'service-card--wide': option.value === 'flipbook' && flipbookOpen
            }"
          >
            <label class="service-label">
              <span class="service-head">
                <input
                  type="checkbox"
                  :checked="form.services.includes(option.value)"
                  @change="toggleService(option.value)"
                />
                <span class="service-title">{{ option.label }}</span>
              </span>
              <span class="service-desc">{{ option.description }}</span>
            </label>
            <template v-if="option.value === 'flipbook'">
              <button
                type="button"
                class="flipbook-toggle"
                :aria-expanded="flipbookOpen ? 'true' : 'false'"
                @click="toggleFlipbook"
              >
                {{ flipbookOpen ? 'Hide preview' : 'See a preview' }}
              </button>
              <div v-if="flipbookOpen" class="flipbook-preview">
                <div class="flipbook-frame">
                  <button
                    v-if="!flipbookPlaying"
                    type="button"
                    class="flipbook-poster"
                    aria-label="Play the flipbook station preview"
                    @click="flipbookPlaying = true"
                  >
                    <img
                      src="https://i.ytimg.com/vi/hdPUHX47cuk/hq2.jpg"
                      alt=""
                      loading="lazy"
                      width="480"
                      height="360"
                    />
                    <span class="flipbook-play" aria-hidden="true">▶</span>
                  </button>
                  <iframe
                    v-else
                    src="https://www.youtube-nocookie.com/embed/hdPUHX47cuk?autoplay=1"
                    title="Flipbook keepsake station in action"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    referrerpolicy="strict-origin-when-cross-origin"
                    allowfullscreen
                  ></iframe>
                </div>
                <p class="flipbook-caption">
                  Guests record a short clip at the station and take home a printed paper flipbook.
                </p>
              </div>
            </template>
          </div>
        </div>
        <p class="hint">Pricing for your selections appears in the estimate.</p>
      </section>

      <section>
        <h2>Setup</h2>
        <label>
          Is there a power outlet near the setup spot?
          <select v-model="form.hasPower">
            <option value="yes">Yes</option>
            <option value="no">No</option>
            <option value="unsure">Not sure</option>
          </select>
        </label>
        <label>
          Is there a wall or backdrop for the flipbook station or stage?
          <select v-model="form.hasWall">
            <option value="yes">Yes</option>
            <option value="no">No</option>
            <option value="unsure">Not sure</option>
          </select>
        </label>
      </section>

      <section>
        <h2>Music</h2>
        <p class="hint">
          Pick one song per moment. Use the format <em>Artist - Track (Remix or Version)</em>, and
          add a Spotify or download link if you have one. Other links are fine too.
        </p>
        <div v-for="category in MUSIC_CATEGORIES" :key="category.key" class="song-row">
          <label>
            {{ category.label }}
            <input
              v-model="songs[category.key].track"
              type="text"
              placeholder="Artist - Track (Remix or Version)"
            />
          </label>
          <label>
            Link
            <input
              v-model="songs[category.key].link"
              type="url"
              placeholder="Spotify or download link"
            />
          </label>
        </div>
        <fieldset class="must-plays">
          <legend>Must-play songs (up to 5)</legend>
          <div v-for="(entry, index) in form.mustPlays" :key="index" class="song-row">
            <label>
              Song {{ index + 1 }}
              <input
                v-model="entry.track"
                type="text"
                placeholder="Artist - Track (Remix or Version)"
              />
            </label>
            <label>
              Link
              <input v-model="entry.link" type="url" placeholder="Spotify or download link" />
            </label>
          </div>
        </fieldset>

        <fieldset class="do-not-play">
          <legend>Songs you do not want played</legend>
          <p class="hint">List specific songs only. Add as many as you need.</p>
          <div v-for="(_, index) in form.doNotPlays" :key="index" class="list-row">
            <input
              v-model="form.doNotPlays[index]"
              type="text"
              placeholder="Artist - Track"
              :aria-label="`Do-not-play song ${index + 1}`"
            />
            <button type="button" class="link-button" @click="removeDoNotPlay(index)">
              Remove
            </button>
          </div>
          <button type="button" class="link-button" @click="addDoNotPlay">+ Add a song</button>
        </fieldset>

        <fieldset class="genres">
          <legend>Music styles you like</legend>
          <div class="chip-grid">
            <label
              v-for="genre in GENRE_OPTIONS"
              :key="genre"
              class="chip"
              :class="{ selected: form.genres.includes(genre) }"
            >
              <input
                type="checkbox"
                :checked="form.genres.includes(genre)"
                @change="toggleIn(form.genres, genre)"
              />
              {{ genre }}
            </label>
          </div>
          <details v-if="form.genres.includes('Dance & electronic')" class="subgenres" open>
            <summary>Electronic subgenres (optional)</summary>
            <div class="chip-grid">
              <label
                v-for="sub in ELECTRONIC_SUBGENRE_OPTIONS"
                :key="sub"
                class="chip"
                :class="{ selected: form.subgenres.includes(sub) }"
              >
                <input
                  type="checkbox"
                  :checked="form.subgenres.includes(sub)"
                  @change="toggleIn(form.subgenres, sub)"
                />
                {{ sub }}
              </label>
            </div>
          </details>
        </fieldset>

        <label
          >Anything else about your music taste or eras<input
            v-model="form.musicStyles"
            type="text"
        /></label>
        <label
          >Family traditions or special requests<textarea v-model="form.familyRequests" rows="3" />
        </label>
        <label
          >MC notes (names, pronunciations, toasts, announcements)<textarea
            v-model="form.mcNotes"
            rows="3"
          />
        </label>
      </section>

      <section>
        <h2>Wrap-up</h2>
        <label
          >Budget range<input v-model="form.budget" type="text" placeholder="Optional"
        /></label>
        <label>How did you hear about us?<input v-model="form.referral" type="text" /></label>
        <label>Anything else<textarea v-model="form.notes" rows="4" /></label>
      </section>

      <div class="honeypot" aria-hidden="true">
        <label
          >Website<input v-model="form.website" type="text" tabindex="-1" autocomplete="off"
        /></label>
      </div>

      <aside class="estimate" aria-live="polite">
        <h2>Estimate</h2>
        <ul>
          <li v-for="line in estimate.lines" :key="line.label">
            <span>{{ line.label }}</span>
            <span>${{ line.amount.toFixed(2) }}</span>
          </li>
        </ul>
        <p class="total">
          Estimated total: <strong>${{ estimate.total.toFixed(2) }} CAD</strong>
        </p>
        <p class="fine-print">
          Plus applicable taxes. Estimate only; final quote confirmed after we talk.
        </p>
      </aside>

      <div class="draft-dock">
        <section v-show="draftOpen" id="draft-panel" class="draft-panel">
          <h2>Save or resume your progress</h2>
          <p class="fine-print">
            Not ready to send? We'll email you a short save code. Enter it with the same email later
            to pick up where you left off. Codes work for 30 days.
          </p>
          <label
            >Email for your save code<input
              v-model="draftEmail"
              type="email"
              :placeholder="form.email || 'you@example.com'"
              @keydown.enter.prevent="saveProgress"
          /></label>
          <button type="button" class="draft-button" :disabled="draftBusy" @click="saveProgress">
            {{ draftCode ? 'Update saved progress' : 'Email me a save code' }}
          </button>
          <div class="draft-resume">
            <label
              >Save code<input
                v-model="resumeCode"
                type="text"
                maxlength="5"
                autocomplete="off"
                @keydown.enter.prevent="resumeProgress"
            /></label>
            <label
              >Email on file<input
                v-model="resumeEmail"
                type="email"
                @keydown.enter.prevent="resumeProgress"
            /></label>
            <button
              type="button"
              class="draft-button"
              :disabled="draftBusy"
              @click="resumeProgress"
            >
              Load saved progress
            </button>
          </div>
          <p v-if="draftMessage" class="notice notice--success" role="status">{{ draftMessage }}</p>
          <p v-if="draftError" class="notice notice--error" role="alert">{{ draftError }}</p>
        </section>
        <div class="draft-bar">
          <p class="draft-bar-text">
            <span class="draft-bar-title">Save your progress</span>
            <span class="draft-bar-sub">Get a code by email and pick up later</span>
          </p>
          <button
            type="button"
            class="draft-button draft-toggle"
            aria-controls="draft-panel"
            :aria-expanded="draftOpen"
            @click="draftOpen = !draftOpen"
          >
            {{ draftOpen ? 'Close' : 'Save or resume' }}
          </button>
        </div>
      </div>

      <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="submitting">
        {{ submitting ? 'Sending…' : 'Send booking request' }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.wedding-intake {
  position: relative;
  isolation: isolate;
  --cream: #f6efe0;
  --beige: #ebe0c8;
  --ink: #141414;
  --body: #2b2822;
  --muted: #6e6556;
  --gold: #b8922e;
  --gold-light: #f1d98a;
  --white: #ffffff;
  max-width: 720px;
  margin: 0 auto;
  padding: 2.5rem 1.25rem 4rem;
  background: linear-gradient(180deg, var(--cream), var(--beige));
  color: var(--body);
  min-height: 100vh;
  box-sizing: border-box;
  font-family: Georgia, 'Times New Roman', serif;
}
header {
  text-align: center;
  margin-bottom: 2.5rem;
}
.brand-mark {
  display: block;
  width: 64px;
  height: auto;
  margin: 0 auto 0.75rem;
  opacity: 0.85;
}
.wedding-intake::before {
  content: '';
  position: absolute;
  top: 9rem;
  left: 50%;
  width: min(440px, 90vw);
  aspect-ratio: 402 / 269;
  transform: translateX(-50%);
  background: url('/festivall_emblem_black.png') center / contain no-repeat;
  opacity: 0.05;
  pointer-events: none;
  z-index: -1;
}
.eyebrow {
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.22em;
  font-size: 0.75rem;
  margin: 0 0 0.5rem;
}
h1 {
  color: var(--ink);
  font-weight: 400;
  font-size: 2.2rem;
  margin: 0 0 0.75rem;
}
header p:last-child {
  color: var(--muted);
  font-size: 0.95rem;
  margin: 0 auto;
  max-width: 520px;
}
/* Shiny gold ribbon: a thin gradient band with a bright highlight */
h2 {
  position: relative;
  color: var(--ink);
  font-weight: 400;
  font-size: 1.35rem;
  margin: 0 0 1rem;
  padding: 0.5rem 0 0.75rem;
  border-bottom: 0;
}
h2::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: linear-gradient(
    90deg,
    var(--gold) 0%,
    var(--gold-light) 35%,
    #fff6d0 50%,
    var(--gold-light) 65%,
    var(--gold) 100%
  );
  box-shadow: 0 1px 2px rgba(184, 146, 46, 0.35);
}
section,
.estimate {
  background: var(--white);
  border: 1px solid #e4d8bd;
  border-radius: 8px;
  padding: 1.25rem 1.5rem;
  margin-bottom: 1.5rem;
  box-shadow: 0 1px 3px rgba(60, 45, 15, 0.06);
}
label {
  display: block;
  margin: 0.6rem 0;
  color: var(--body);
  font-size: 0.95rem;
}
input:not([type='checkbox']),
select,
textarea {
  width: 100%;
  margin-top: 0.3rem;
  padding: 0.55rem 0.65rem;
  box-sizing: border-box;
  background: var(--white);
  color: var(--ink);
  border: 1px solid #cdbf9f;
  border-radius: 4px;
  font: inherit;
}
input[type='checkbox'] {
  width: auto;
  margin: 0;
  accent-color: var(--gold);
}
input:focus,
select:focus,
textarea:focus {
  outline: 2px solid var(--gold);
  outline-offset: 1px;
  border-color: var(--gold);
}
.notice--success {
  background: var(--white);
  color: var(--ink);
  border: 1px solid var(--gold);
  border-top: 3px solid var(--gold);
  padding: 1rem 1.25rem;
  border-radius: 6px;
}
.service-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.75rem;
}
.service-card {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  margin: 0;
  padding: 0.9rem 1rem;
  border: 1px solid #e4d8bd;
  border-radius: 6px;
  background: #fdfbf6;
  cursor: pointer;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}
.service-card:hover {
  border-color: var(--gold);
}
.service-card--wide {
  grid-column: 1 / -1;
}
.service-label {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  cursor: pointer;
}
.service-card.selected {
  border-color: var(--gold);
  box-shadow:
    inset 0 3px 0 var(--gold),
    0 1px 4px rgba(184, 146, 46, 0.2);
  background: #fffdf5;
}
.service-head {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}
.service-head input {
  width: auto;
  margin: 0;
  accent-color: var(--gold);
}
.service-title {
  color: var(--ink);
  font-size: 1rem;
  font-weight: 600;
}
.service-desc {
  color: var(--muted);
  font-size: 0.88rem;
  line-height: 1.45;
}
@media (max-width: 560px) {
  .service-grid {
    grid-template-columns: 1fr;
  }
}
.flipbook-toggle {
  align-self: flex-start;
  padding: 0.45rem 1rem;
  margin-top: 0.25rem;
  border: 1px solid var(--gold);
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font-size: 0.85rem;
  cursor: pointer;
}
.flipbook-toggle:hover,
.flipbook-toggle:focus-visible {
  background: rgba(212, 175, 55, 0.12);
}
.flipbook-preview {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  margin: 0.5rem 0 0;
  padding: 1rem 1rem 1.1rem;
  background: linear-gradient(180deg, var(--cream), var(--beige));
  border: 1px solid #e4d8bd;
  border-radius: 8px;
}
.flipbook-frame {
  position: relative;
  width: min(180px, 60%);
  aspect-ratio: 9 / 16;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--gold);
  box-shadow: 0 3px 10px rgba(60, 45, 15, 0.15);
  background: var(--ink);
}
.flipbook-frame iframe,
.flipbook-poster,
.flipbook-poster img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
}
.flipbook-poster {
  padding: 0;
  cursor: pointer;
  background: none;
  border: 0;
}
.flipbook-poster img {
  object-fit: cover;
}
.flipbook-play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 46px;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding-left: 3px;
  border-radius: 50%;
  background: linear-gradient(180deg, var(--gold-light), var(--gold));
  color: var(--ink);
  font-size: 1rem;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
}
.flipbook-caption {
  margin: 0;
  font-size: 0.85rem;
  color: var(--muted);
  text-align: center;
  max-width: 380px;
}
.hint {
  font-size: 0.9rem;
  color: var(--muted);
  margin: 0 0 0.75rem;
}
.song-row {
  display: grid;
  grid-template-columns: 1.6fr 1fr;
  gap: 0.75rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid #efe6d2;
}
.song-row:last-of-type {
  border-bottom: 0;
}
.song-row label {
  margin: 0;
  font-size: 0.9rem;
}
@media (max-width: 560px) {
  .song-row {
    grid-template-columns: 1fr;
  }
}
.honeypot {
  position: absolute;
  left: -10000px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}
.estimate ul {
  list-style: none;
  padding: 0;
  margin: 0;
}
.estimate li {
  display: flex;
  justify-content: space-between;
  padding: 0.35rem 0;
  color: var(--body);
  border-bottom: 1px solid #efe6d2;
}
.total {
  color: var(--ink);
  font-size: 1.1rem;
  margin: 1rem 0 0.25rem;
}
.total strong {
  color: var(--gold);
  font-weight: 700;
}
.fine-print {
  font-size: 0.85rem;
  color: var(--muted);
  margin: 0;
}
.notice--error {
  color: #9b2c1f;
}
button[type='submit'] {
  display: block;
  width: 100%;
  padding: 0.85rem 1.5rem;
  cursor: pointer;
  background: linear-gradient(180deg, var(--gold-light), var(--gold));
  color: var(--ink);
  border: 1px solid var(--gold);
  border-radius: 4px;
  font: inherit;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  box-shadow: 0 2px 6px rgba(184, 146, 46, 0.35);
}
button[type='submit']:hover:not(:disabled) {
  filter: brightness(1.05);
}
button:disabled {
  opacity: 0.6;
  cursor: wait;
}
.must-plays,
.do-not-play,
.genres {
  border: 1px solid rgba(184, 146, 46, 0.35);
  border-radius: 6px;
  padding: 0.75rem 1rem 1rem;
  margin: 1rem 0;
  background: rgba(255, 255, 255, 0.55);
}
legend {
  color: var(--ink);
  padding: 0 0.4rem;
  font-size: 1rem;
}
.list-row {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  margin-bottom: 0.5rem;
}
.list-row input {
  flex: 1;
}
.draft-dock {
  position: sticky;
  bottom: 0;
  z-index: 10;
  margin: 0 -0.5rem 1.5rem;
  padding: 0 0.5rem 0.5rem;
  background: var(--beige);
}

.draft-panel {
  margin: 0 0 0.5rem;
  max-height: 55vh;
  overflow-y: auto;
  box-shadow: 0 -6px 18px rgba(60, 45, 15, 0.14);
}

.draft-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.65rem 1rem;
  background: var(--white);
  border: 1px solid var(--gold);
  border-top: 3px solid var(--gold);
  border-radius: 8px;
  box-shadow: 0 4px 14px rgba(60, 45, 15, 0.18);
}

.draft-bar-text {
  margin: 0;
  display: flex;
  flex-direction: column;
  line-height: 1.25;
}

.draft-bar-title {
  color: var(--ink);
  font-size: 0.95rem;
}

.draft-bar-sub {
  color: var(--muted);
  font-size: 0.8rem;
}

.draft-toggle {
  margin-top: 0;
  flex-shrink: 0;
}

.draft-panel label {
  margin: 0.4rem 0 0;
}

.draft-resume {
  display: grid;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

.draft-resume label {
  margin: 0;
}

.draft-button {
  justify-self: start;
  width: auto;
  display: inline-block;
  margin-top: 0.5rem;
  padding: 0.55rem 1.1rem;
  background: var(--white);
  color: var(--ink);
  border: 1px solid var(--gold);
  border-radius: 4px;
  font: inherit;
  font-size: 0.9rem;
  letter-spacing: 0.04em;
  cursor: pointer;
}

.draft-button:hover:not(:disabled) {
  background: var(--gold-light);
}

.link-button {
  background: none;
  border: none;
  color: var(--gold);
  cursor: pointer;
  text-decoration: underline;
  padding: 0.25rem 0.5rem;
  font: inherit;
  font-size: 0.9rem;
}
.chip-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0.5rem 0;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  margin: 0;
  white-space: nowrap;
  padding: 0.35rem 0.75rem;
  border: 1px solid rgba(20, 20, 20, 0.25);
  border-radius: 999px;
  background: var(--white);
  cursor: pointer;
  font-size: 0.9rem;
}
.chip.selected {
  border-color: var(--gold);
  background: var(--gold-light);
  color: var(--ink);
}
.subgenres summary {
  cursor: pointer;
  color: var(--muted);
  margin-top: 0.5rem;
}
</style>
