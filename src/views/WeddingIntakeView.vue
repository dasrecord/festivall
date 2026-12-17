<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { useHead } from '@vueuse/head'
import { festivall_db } from '@/firebase.js'
import { estimateWeddingGig, WEDDING_RATES } from '../../functions/wedding-pricing.js'

useHead({
  title: 'Wedding Booking — Das Record | Festivall',
  meta: [
    {
      name: 'description',
      content:
        'Book Das Record for your wedding: DJ, MC, ceremony and cocktail audio, lighting, and a flipbook keepsake station.'
    }
  ]
})

const SERVICE_OPTIONS = [
  { value: 'dj', label: 'DJ / music' },
  { value: 'mc', label: 'MC / hosting' },
  { value: 'ceremony', label: 'Ceremony audio' },
  { value: 'cocktail', label: 'Cocktail hour audio' },
  { value: 'lighting', label: `Lighting (+$${WEDDING_RATES.lightingAddon})` },
  { value: 'flipbook', label: `Flipbook keepsake station (+$${WEDDING_RATES.flipbookAddon}), guests take home a printed flipbook` },
  { value: 'livestream', label: 'Livestream of the ceremony' },
  { value: 'photo', label: 'Photo / video (quoted separately)' }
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
  ceremonyTime: '',
  receptionStart: '',
  receptionEnd: '',
  services: [] as string[],
  hasPower: 'yes',
  hasWall: 'yes',
  distanceKm: 109,
  mustPlay: '',
  doNotPlay: '',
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

const estimate = computed(() =>
  estimateWeddingGig({
    hours: Number(form.hours),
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

function toggleService(value: string) {
  const index = form.services.indexOf(value)
  if (index === -1) form.services.push(value)
  else form.services.splice(index, 1)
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
    error.value = 'Something went wrong sending your request. Please try again or email us directly.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="wedding-intake">
    <header>
      <p class="eyebrow">Das Record · Weddings</p>
      <h1>Book your wedding music</h1>
      <p>
        Tell us about the day and we'll send a quote. The estimate below updates as you fill in
        the form. Final pricing is confirmed after we talk.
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
        <label>Approximate guest count<input v-model="form.guestCount" type="number" min="0" /></label>
        <label>Ceremony time<input v-model="form.ceremonyTime" type="time" /></label>
        <label>Reception start<input v-model="form.receptionStart" type="time" /></label>
        <label>Reception end<input v-model="form.receptionEnd" type="time" /></label>
        <label>
          Hours of service needed
          <input v-model="form.hours" type="number" min="1" step="0.5" />
        </label>
        <label>
          Approximate distance from our base (km, one way)
          <input v-model="form.distanceKm" type="number" min="0" />
        </label>
      </section>

      <section>
        <h2>Services *</h2>
        <div class="checks">
          <label v-for="option in SERVICE_OPTIONS" :key="option.value" class="check">
            <input
              type="checkbox"
              :checked="form.services.includes(option.value)"
              @change="toggleService(option.value)"
            />
            {{ option.label }}
          </label>
        </div>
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
        <label>Must-play songs<textarea v-model="form.mustPlay" rows="3" /></label>
        <label>Do-not-play songs or genres<textarea v-model="form.doNotPlay" rows="3" /></label>
        <label>Preferred styles or eras<input v-model="form.musicStyles" type="text" /></label>
        <label>Family traditions or special requests<textarea v-model="form.familyRequests" rows="3" /></label>
        <label>MC notes (names, pronunciations, toasts, announcements)<textarea v-model="form.mcNotes" rows="3" /></label>
      </section>

      <section>
        <h2>Wrap-up</h2>
        <label>Budget range<input v-model="form.budget" type="text" placeholder="Optional" /></label>
        <label>How did you hear about us?<input v-model="form.referral" type="text" /></label>
        <label>Anything else<textarea v-model="form.notes" rows="4" /></label>
      </section>

      <div class="honeypot" aria-hidden="true">
        <label>Website<input v-model="form.website" type="text" tabindex="-1" autocomplete="off" /></label>
      </div>

      <aside class="estimate" aria-live="polite">
        <h2>Estimate</h2>
        <ul>
          <li v-for="line in estimate.lines" :key="line.label">
            <span>{{ line.label }}</span>
            <span>${{ line.amount.toFixed(2) }}</span>
          </li>
        </ul>
        <p class="total">Estimated total: <strong>${{ estimate.total.toFixed(2) }} CAD</strong></p>
        <p class="fine-print">Plus applicable taxes. Estimate only; final quote confirmed after we talk.</p>
      </aside>

      <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="submitting">
        {{ submitting ? 'Sending…' : 'Send booking request' }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.wedding-intake {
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
input,
select,
textarea {
  display: block;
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
.checks {
  display: grid;
  gap: 0.35rem;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  color: var(--body);
}
.check input {
  width: auto;
  margin: 0;
  accent-color: var(--gold);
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
</style>
