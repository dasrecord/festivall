<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { reunion_db } from '@/firebase'
import { useReunionAdmin } from '@/composables/useReunionAdmin'
import { REUNION_FESTIVAL } from '@/config/festivalConfig'
import { createArtistTsv, createMarqueeText, createSetLabel } from '@/utils/livestreamExport'
import { validateStream } from '../../functions/livestream-validation.js'
import {
  downloadLivestreamFile,
  requestLivestream,
  type ArtistSubmission,
  type StreamIntake
} from '@/utils/livestreamApi'

const { isAdmin } = useReunionAdmin()
const isLocalDev = import.meta.env.DEV
const streams = ref<StreamIntake[]>([])
const active = ref<StreamIntake>()
const artists = ref<ArtistSubmission[]>([])
const selectedIds = ref<string[]>([])
const title = ref('')
const date = ref('')
const busy = ref(false)
const message = ref('')
const error = ref('')
const history = ref<Record<string, string[]>>({})
const matching = ref('')
const selected = computed(() =>
  artists.value.filter((artist) => selectedIds.value.includes(artist.id))
)
const marquee = computed(() => createMarqueeText(selected.value))
const tsv = computed(() => createArtistTsv(selected.value))
const api = '/api/livestream-admin'
const intakeUrl = computed(() =>
  active.value ? `${window.location.origin}/livestream/intake/${active.value.id}` : ''
)

function report(cause: unknown) {
  console.error('Livestream admin operation failed:', cause)
  error.value = cause instanceof Error ? cause.message : 'Livestream operation failed.'
}

async function loadStreams() {
  busy.value = true
  error.value = ''
  try {
    const result = await requestLivestream(api, 'GET', undefined, true)
    if (!Array.isArray(result.streams)) throw new Error('Invalid livestream list.')
    streams.value = result.streams
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}

async function openStream(id: string) {
  busy.value = true
  error.value = ''
  active.value = undefined
  artists.value = []
  selectedIds.value = []
  history.value = {}
  try {
    const result = await requestLivestream(`${api}/${id}`, 'GET', undefined, true)
    if (!result.stream || !Array.isArray(result.artists))
      throw new Error('Invalid livestream details.')
    active.value = result.stream
    artists.value = result.artists
    selectedIds.value = result.artists.map((artist) => artist.id)
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}

async function createStream() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const data = validateStream({ title: title.value, date: date.value })
    const result = await requestLivestream(api, 'POST', data, true)
    if (!result.stream) throw new Error('The service did not return the created livestream.')
    title.value = ''
    date.value = ''
    streams.value = [result.stream, ...streams.value]
    active.value = result.stream
    artists.value = []
    selectedIds.value = []
    history.value = {}
    message.value = 'Intake link created. Copy the link below.'
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}

async function toggleOpen() {
  if (!active.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await requestLivestream(
      `${api}/${active.value.id}`,
      'PATCH',
      { open: !active.value.open },
      true
    )
    if (!result.ok) throw new Error('The service did not confirm the status change.')
    active.value.open = !active.value.open
    const listed = streams.value.find((stream) => stream.id === active.value?.id)
    if (listed) listed.open = active.value.open
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}

async function copy(content: string) {
  error.value = ''
  message.value = ''
  try {
    await navigator.clipboard.writeText(content)
    message.value = 'Copied to clipboard.'
  } catch (cause) {
    report(cause)
  }
}

async function matchHistory(key: string, idCode: string) {
  matching.value = key
  error.value = ''
  try {
    const sources = [
      ...new Set([
        REUNION_FESTIVAL.collections.participants,
        REUNION_FESTIVAL.priorYearCollection,
        'applications_2025',
        'orders_2025'
      ])
    ]
    const results = await Promise.all(
      sources.map(async (source) => {
        const snapshot = await getDocs(
          query(collection(reunion_db, source), where('id_code', '==', idCode))
        )
        return snapshot.docs.map((doc) => {
          const data = doc.data()
          const name =
            data.roles?.act_name ||
            data.act_name ||
            data.contact?.fullname ||
            data.fullname ||
            'Unnamed record'
          return `${source} / ${doc.id}: ${name}`
        })
      })
    )
    history.value[key] = results.flat()
  } catch (cause) {
    report(cause)
  } finally {
    matching.value = ''
  }
}

watch(
  isAdmin,
  (allowed) => {
    if (allowed) void loadStreams()
    else {
      streams.value = []
      active.value = undefined
      artists.value = []
      selectedIds.value = []
      history.value = {}
    }
  },
  { immediate: true }
)
</script>

<template>
  <main class="festivall-admin livestream-admin">
    <header class="admin-banner">
      <RouterLink to="/dashboard" class="admin-brand" aria-label="Festivall dashboard">
        <img src="@/assets/images/festivall_emblem_white.png" alt="Festivall" class="admin-logo" />
      </RouterLink>
      <h1>Livestream artist intake</h1>
      <RouterLink to="/dashboard" class="back-link">← Dashboard</RouterLink>
    </header>
    <div class="admin-content">
      <p class="intro">
        Keep scheduling in Google Calendar. Create an intake link here and send it by SMS, email, or
        in the calendar invite. Do not include your home address in the title.
      </p>
      <p v-if="isLocalDev" class="notice notice--info">
        Local test mode: intakes are saved privately on this computer, not published to
        festivall.ca. Localhost links cannot be used by artists on other devices.
      </p>
      <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
      <p v-if="message" class="notice notice--success" role="status">{{ message }}</p>
      <p v-if="!isAdmin" class="notice notice--error" role="alert">
        Admin access required. <RouterLink to="/login">Sign in</RouterLink>
      </p>
      <div v-else class="admin-grid">
        <section class="panel">
          <h2>Create an intake link</h2>
          <form novalidate @submit.prevent="createStream">
            <label
              >Stream title
              <input v-model="title" required maxlength="120" placeholder="Friday livestream"
            /></label>
            <label>Date from calendar invite <input v-model="date" type="date" required /></label>
            <button class="button--primary" type="submit" :disabled="busy">
              {{ busy ? 'Please wait...' : 'Create link' }}
            </button>
          </form>
        </section>
        <section class="panel">
          <div class="section-heading">
            <h2>
              Livestreams <span class="badge">{{ streams.length }}</span>
            </h2>
            <button :disabled="busy" @click="loadStreams">Refresh list</button>
          </div>
          <p v-if="busy" role="status">Loading / saving...</p>
          <p v-if="!busy && !error && !streams.length">No livestream intakes yet.</p>
          <div class="stream-list">
            <button
              v-for="stream in streams"
              :key="stream.id"
              :disabled="busy"
              :aria-pressed="active?.id === stream.id"
              @click="openStream(stream.id)"
            >
              <span>{{ stream.date }} &middot; {{ stream.title }}</span>
              <span class="badge" :class="stream.open ? 'badge--open' : 'badge--closed'">{{
                stream.open ? 'Open' : 'Closed'
              }}</span>
            </button>
          </div>
        </section>
        <section v-if="active" class="panel panel--wide">
          <div class="section-heading">
            <h2>{{ active.title }} &middot; {{ active.date }}</h2>
            <span class="badge" :class="active.open ? 'badge--open' : 'badge--closed'">{{
              active.open ? 'Open' : 'Closed'
            }}</span>
          </div>
          <a :href="intakeUrl" target="_blank" rel="noopener noreferrer">{{ intakeUrl }}</a>
          <div class="actions">
            <button class="button--primary" @click="copy(intakeUrl)">Copy intake link</button>
            <button :disabled="busy" @click="toggleOpen">
              {{ active.open ? 'Close intake' : 'Reopen intake' }}
            </button>
            <button :disabled="busy" @click="openStream(active.id)">Refresh submissions</button>
          </div>
          <p>
            Anyone with this link can submit while intake is open. Share it privately with invited
            artists.
          </p>
          <h3>Artist submissions ({{ artists.length }})</h3>
          <p>
            Select entries to include in the exports. Review shout-outs before putting them on air.
            If an artist submitted twice, select only the desired entry.
          </p>
          <p v-if="!artists.length">No submissions yet.</p>
          <article v-for="artist in artists" :key="artist.id">
            <label class="selection"
              ><input v-model="selectedIds" type="checkbox" :value="artist.id" />
              {{ createSetLabel(artist) }}</label
            >
            <small>Submitted {{ artist.submittedAt }}</small>
            <ul>
              <li v-for="(line, index) in artist.shoutouts" :key="index">{{ line }}</li>
            </ul>
            <div
              v-for="(profile, index) in artist.secondArtist
                ? [artist, artist.secondArtist]
                : [artist]"
              :key="index"
              class="artist-profile"
            >
              <h4 v-if="artist.secondArtist">
                {{ profile.artistName }} &middot; {{ profile.instagram }}
              </h4>
              <div class="actions">
                <a
                  v-if="profile.logoUrl"
                  :href="profile.logoUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  >Logo</a
                >
                <a
                  v-if="profile.headshotUrl"
                  :href="profile.headshotUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  >Headshot</a
                >
                <a
                  v-for="(link, assetIndex) in profile.additionalAssets"
                  :key="assetIndex"
                  :href="link"
                  target="_blank"
                  rel="noopener noreferrer"
                  >Asset {{ assetIndex + 1 }}</a
                >
              </div>
              <template v-if="profile.idCode">
                <p>Festivall ID: {{ profile.idCode }} (self-reported, not verified)</p>
                <button
                  :disabled="!!matching"
                  @click="matchHistory(`${artist.id}:${index}`, profile.idCode)"
                >
                  {{
                    matching === `${artist.id}:${index}`
                      ? 'Looking up...'
                      : 'Find past Reunion records'
                  }}
                </button>
                <template v-if="history[`${artist.id}:${index}`]">
                  <p v-if="!history[`${artist.id}:${index}`].length">
                    No matching record in the configured Reunion collections.
                  </p>
                  <ul v-else>
                    <li v-for="match in history[`${artist.id}:${index}`]" :key="match">
                      {{ match }}
                    </li>
                  </ul>
                  <small
                    >Check matches manually. A code may match multiple years or people; no
                    historical data is automatically overwritten.</small
                  >
                </template>
              </template>
            </div>
          </article>
          <h3>TouchDesigner exports ({{ selected.length }} selected)</h3>
          <p>
            Marquee: one line of artist names, Instagram handles, and shout-outs separated by |.
            Copy it into a Text DAT or download a UTF-8 file.
          </p>
          <textarea :value="marquee" readonly rows="4" aria-label="Marquee preview" />
          <div class="actions">
            <button :disabled="!selected.length" @click="copy(marquee)">Copy marquee</button>
            <button
              :disabled="!selected.length"
              @click="
                downloadLivestreamFile(
                  marquee,
                  `livestream-${active.date}-marquee.txt`,
                  'text/plain'
                )
              "
            >
              Download .txt
            </button>
            <button :disabled="!selected.length" @click="copy(tsv)">Copy artist TSV</button>
            <button
              :disabled="!selected.length"
              @click="
                downloadLivestreamFile(
                  tsv,
                  `livestream-${active.date}-artists.tsv`,
                  'text/tab-separated-values'
                )
              "
            >
              Download .tsv
            </button>
          </div>
          <p>
            TSV has one set per row and includes logo, headshot, and additional asset URLs. When a
            two-artist set is selected, extra columns include its format and second artist's
            information. Neither export includes ID codes or past participant details. Downloads are
            snapshots, not a live feed.
          </p>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
form,
.stream-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
form,
.stream-list {
  gap: 18px;
}
.stream-list button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  text-align: left;
}
.stream-list button > span:first-child {
  min-width: 0;
  overflow-wrap: anywhere;
}
.stream-list .badge {
  flex-shrink: 0;
}
button[aria-pressed='true'] {
  border-color: var(--admin-accent);
  background: #253343;
}
article {
  padding: 1rem 0;
  border-bottom: 1px solid var(--admin-border);
}
.artist-profile + .artist-profile {
  margin-top: 1rem;
  padding-top: 1rem;
  border-top: 1px solid var(--admin-border);
}
.selection {
  flex-direction: row;
  align-items: center;
  font-weight: bold;
}
</style>
