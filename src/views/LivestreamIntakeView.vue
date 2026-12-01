<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useHead } from '@vueuse/head'
import { requestLivestream, type StreamIntake } from '@/utils/livestreamApi'
import { validateArtist } from '../../functions/livestream-validation.js'

const route = useRoute()
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
const stream = ref<StreamIntake>()
const loading = ref(true)
const saving = ref(false)
const submitted = ref(false)
const error = ref('')
const submissionId = crypto.randomUUID()
const playingTogether = ref(false)
const setFormat = ref<'b2b' | 'tag-team' | 'together'>('b2b')
const secondArtist = ref({
  artistName: '',
  instagram: '',
  idCode: '',
  logoUrl: '',
  headshotUrl: '',
  additionalAssets: ''
})
const form = ref({
  artistName: '',
  instagram: '',
  idCode: '',
  shoutouts: '',
  logoUrl: '',
  headshotUrl: '',
  additionalAssets: ''
})
const endpoint = `/api/livestream-intake/${encodeURIComponent(String(route.params.id))}`

onMounted(async () => {
  try {
    const result = await requestLivestream(endpoint)
    if (!result.stream) throw new Error('The service did not return a livestream.')
    stream.value = result.stream
  } catch (cause) {
    console.error('Unable to load livestream intake:', cause)
    error.value = cause instanceof Error ? cause.message : 'Could not load this intake form.'
  } finally {
    loading.value = false
  }
})

async function submit() {
  error.value = ''
  saving.value = true
  try {
    const body = {
      ...form.value,
      ...(playingTogether.value
        ? { setFormat: setFormat.value, secondArtist: secondArtist.value }
        : {}),
      submissionId
    }
    validateArtist(body)
    const result = await requestLivestream(endpoint, 'POST', body)
    if (!result.ok) throw new Error('The service did not confirm your submission.')
    submitted.value = true
  } catch (cause) {
    console.error('Unable to submit livestream information:', cause)
    error.value =
      cause instanceof Error
        ? cause.message
        : 'Your information could not be saved. Please try again.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <main class="intake">
    <p class="eyebrow">Festivall livestream</p>
    <h1>Artist stream info</h1>
    <p v-if="loading" role="status">Loading your livestream...</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template v-if="stream">
      <h2>{{ stream.title }}</h2>
      <p>{{ stream.date }} &middot; Your calendar invite has the time and location.</p>
      <p v-if="submitted" class="success" role="status">
        Thanks! Your stream info has been saved. Contact the organizer if you need to change it.
      </p>
      <p v-else-if="!stream.open">
        This livestream intake is closed. Please contact the organizer.
      </p>
      <form v-else @submit.prevent="submit">
        <p>
          Send the name, handle, and shout-outs you want displayed on stream. Your asset links are
          for the production team. No account is needed.
        </p>
        <label
          >Artist / display name
          <input v-model="form.artistName" required maxlength="120" autocomplete="nickname" />
        </label>
        <label
          >Instagram @handle
          <input
            v-model="form.instagram"
            required
            maxlength="31"
            placeholder="@yourhandle"
            autocapitalize="none"
            spellcheck="false"
          />
        </label>
        <label
          >Festivall ID code (optional)
          <input
            v-model="form.idCode"
            maxlength="64"
            placeholder="Your previous Reunion ID code"
            autocapitalize="none"
            spellcheck="false"
          />
          <small
            >Have a code from a previous Reunion? The organizer can use it to match your past artist
            record. It is not a login and is not included in stream exports.</small
          >
        </label>
        <label class="together-toggle">
          <input v-model="playingTogether" type="checkbox" />
          Playing with another artist?
        </label>
        <fieldset v-if="playingTogether">
          <legend>Two-artist set</legend>
          <p>
            Submit once for the set. Both names and handles appear on stream; shout-outs below are
            shared.
          </p>
          <label
            >Set format
            <select v-model="setFormat">
              <option value="b2b">B2B</option>
              <option value="tag-team">Tag team</option>
              <option value="together">Performing together</option>
            </select>
          </label>
          <label
            >Second artist / display name
            <input v-model="secondArtist.artistName" required maxlength="120" />
          </label>
          <label
            >Second artist Instagram @handle
            <input
              v-model="secondArtist.instagram"
              required
              maxlength="31"
              placeholder="@theirhandle"
              autocapitalize="none"
              spellcheck="false"
            />
          </label>
          <label
            >Second artist Festivall ID code (optional)
            <input
              v-model="secondArtist.idCode"
              maxlength="64"
              autocapitalize="none"
              spellcheck="false"
            />
          </label>
          <label
            >Second artist logo link (optional)
            <input
              v-model="secondArtist.logoUrl"
              type="url"
              maxlength="2048"
              placeholder="https://..."
            />
          </label>
          <label
            >Second artist headshot link (optional)
            <input
              v-model="secondArtist.headshotUrl"
              type="url"
              maxlength="2048"
              placeholder="https://..."
            />
          </label>
          <label
            >Second artist other asset links (optional, one URL per line)
            <textarea
              v-model="secondArtist.additionalAssets"
              rows="3"
              maxlength="10000"
              placeholder="https://..."
            />
            <small>Up to 10 links. Enable viewing/downloading without a login.</small>
          </label>
        </fieldset>
        <label
          >{{ playingTogether ? 'Shared marquee shout-outs' : 'Marquee shout-outs' }} (optional, one
          per line)
          <textarea
            v-model="form.shoutouts"
            rows="5"
            maxlength="3000"
            placeholder="Shout out to the crew!&#10;Follow @mycollective"
          />
          <small
            >Up to 20 lines, 300 characters each. These words may appear publicly on the
            livestream.</small
          >
        </label>
        <label
          >Logo link (optional)
          <input v-model="form.logoUrl" type="url" maxlength="2048" placeholder="https://..." />
        </label>
        <label
          >Headshot link (optional)
          <input v-model="form.headshotUrl" type="url" maxlength="2048" placeholder="https://..." />
        </label>
        <label
          >Other asset links (optional, one URL per line)
          <textarea
            v-model="form.additionalAssets"
            rows="3"
            maxlength="10000"
            placeholder="https://..."
          />
          <small
            >Up to 10 links. Enable viewing/downloading without a login on Drive, Dropbox, etc.
            Transparent PNG logos and high-resolution headshots work best.</small
          >
        </label>
        <button :disabled="saving" type="submit">
          {{ saving ? 'Saving...' : 'Send stream info' }}
        </button>
      </form>
    </template>
  </main>
</template>

<style scoped>
.intake {
  max-width: 680px;
  margin: 0 auto;
  padding: 40px 20px 80px;
  color: #eee;
}
.eyebrow {
  text-transform: uppercase;
  letter-spacing: 0.15em;
  color: #bbb;
}
form,
label,
fieldset {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
form {
  gap: 24px;
}
input,
textarea,
select {
  font: inherit;
  padding: 12px;
  background: #252525;
  color: #fff;
  border: 1px solid #777;
  border-radius: 6px;
  width: 100%;
  box-sizing: border-box;
}
.together-toggle {
  flex-direction: row;
  align-items: center;
}
.together-toggle input {
  width: 18px;
  height: 18px;
  accent-color: var(--festivall-baby-blue);
}
fieldset {
  min-width: 0;
  border: 1px solid #777;
  border-radius: 6px;
  padding: 20px;
  gap: 20px;
}
legend {
  padding: 0 8px;
  color: var(--festivall-baby-blue);
}
small {
  color: #bbb;
  line-height: 1.5;
}
button {
  padding: 14px;
  font: inherit;
  cursor: pointer;
}
button:disabled {
  cursor: wait;
  opacity: 0.6;
}
.error {
  color: #ffaaaa;
}
.success {
  color: #aaffcc;
}
</style>
