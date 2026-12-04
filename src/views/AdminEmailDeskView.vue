<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth'
import { festivall_auth } from '@/firebase'
import { useReunionAdmin } from '@/composables/useReunionAdmin'
import { SMS_ADMIN_UID } from '../../functions/admin-uids.js'
import { isValidEmail } from '../../functions/email-address.js'
import { MAX_CSV_BYTES, MAX_CSV_ROWS, parseSmsCsv } from '@/utils/smsCsv'

type Purpose = 'artist-outreach' | 'promotion'
type Contact = {
  id: string
  email: string
  name: string
  sources: string[]
  suppressed: boolean
  consents: Partial<Record<Purpose, { status: string; evidence: string }>>
}
type Candidate = { email: string; name: string }
type Preview = {
  recipients: { id: string; email: string; name: string }[]
  excluded: { id: string; reason: string }[]
}
const { currentUser } = useReunionAdmin()
const allowed = computed(() => currentUser.value?.uid === SMS_ADMIN_UID)
const contacts = ref<Contact[]>([])
const selected = ref<string[]>([])
const candidates = ref<Candidate[]>([])
const rows = ref<string[][]>([])
const header = ref(true)
const emailColumn = ref(-1)
const nameColumn = ref(-1)
const source = ref('')
const manualEmail = ref('')
const manualName = ref('')
const purpose = ref<Purpose>('artist-outreach')
const consent = ref('unknown')
const evidence = ref('')
const reviewed = ref(false)
const subject = ref('')
const body = ref('')
const preview = ref<Preview>()
const suppressionEmail = ref('')
const suppressionReason = ref('')
const password = ref('')
const error = ref('')
const notice = ref('')
const busy = ref(false)
const needsReauth = ref(false)
const columns = computed(() =>
  Array.from({ length: Math.max(0, ...rows.value.map((row) => row.length)) }, (_, index) => ({
    index,
    name: header.value ? rows.value[0]?.[index] || `Column ${index + 1}` : `Column ${index + 1}`
  }))
)
const mapped = computed(() => {
  if (emailColumn.value < 0) return []
  return (header.value ? rows.value.slice(1) : rows.value).map((row) => ({
    email: (row[emailColumn.value] || '').trim(),
    name: nameColumn.value < 0 ? '' : (row[nameColumn.value] || '').trim()
  }))
})
const allCandidates = computed(() => [...candidates.value, ...mapped.value])
const duplicateCount = computed(() => {
  const emails = allCandidates.value.map((row) => row.email.trim().toLowerCase())
  return emails.length - new Set(emails).size
})
const invalidCount = computed(
  () =>
    allCandidates.value.filter((row) => !isValidEmail(row.email) || row.name.length > 160).length
)
const importPage = ref(1)
const importPages = computed(() => Math.max(1, Math.ceil(allCandidates.value.length / 20)))
const displayed = computed(() =>
  allCandidates.value.slice((importPage.value - 1) * 20, importPage.value * 20)
)

async function request(path: string, method = 'GET', payload?: object) {
  const user = festivall_auth.currentUser
  if (!user || user.uid !== SMS_ADMIN_UID) throw new Error('Sign in as the authorized operator.')
  const response = await fetch(`/api/email-desk${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {})
    },
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store'
  })
  if (festivall_auth.currentUser?.uid !== user.uid || currentUser.value?.uid !== user.uid)
    throw new Error('Sign-in changed. The response was discarded.')
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error(
      'Email backend is not configured. Deploy the backend and Hosting rewrite before loading shared data.'
    )
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 428) needsReauth.value = true
    throw new Error(
      typeof result.error === 'string' ? result.error : `Email request failed (${response.status}).`
    )
  }
  return result
}
async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await action()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Email operation failed.'
  } finally {
    busy.value = false
  }
}
async function refresh() {
  const all: Contact[] = []
  let cursor: string | null = null
  do {
    const data = await request(`/contacts${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`)
    if (!Array.isArray(data.contacts)) throw new Error('Invalid contact response.')
    all.push(...data.contacts)
    cursor = data.nextCursor || null
  } while (cursor)
  contacts.value = all
}
async function loadFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  await run(async () => {
    if (file.size > MAX_CSV_BYTES) throw new Error('CSV must be at most 5 MiB.')
    const parsed = parseSmsCsv(await file.text())
    rows.value = parsed.rows
    source.value = file.name.replace(/\.csv$/i, '').slice(0, 100)
    emailColumn.value = -1
    nameColumn.value = -1
    notice.value = 'File parsed on this device. Map the columns and review before import.'
  })
  input.value = ''
}
function addManual() {
  candidates.value.push({ email: manualEmail.value.trim(), name: manualName.value.trim() })
  manualEmail.value = ''
  manualName.value = ''
}
async function importContacts() {
  await run(async () => {
    if (!reviewed.value) throw new Error('Review the source and consent evidence first.')
    if (!source.value.trim()) throw new Error('Enter a source.')
    if (!allCandidates.value.length || allCandidates.value.length > MAX_CSV_ROWS)
      throw new Error('Import between 1 and 5,000 contacts.')
    if (duplicateCount.value) throw new Error('Remove duplicate addresses before importing.')
    if (invalidCount.value) throw new Error('Remove invalid addresses or names before importing.')
    const importRows = allCandidates.value.map((row) => ({
      ...row,
      source: source.value,
      purpose: purpose.value,
      consent: { status: consent.value, evidence: evidence.value }
    }))
    for (let index = 0; index < importRows.length; index += 50) {
      await request('/contacts', 'POST', {
        reviewed: true,
        contacts: importRows.slice(index, index + 50)
      })
    }
    candidates.value = []
    rows.value = []
    await refresh()
    notice.value = 'Import complete. Unknown consent remains ineligible.'
  })
}
async function makePreview() {
  await run(async () => {
    const snapshot = JSON.stringify({
      contactIds: selected.value,
      purpose: purpose.value,
      subject: subject.value,
      body: body.value
    })
    const result = await request('/preview', 'POST', {
      contactIds: selected.value,
      purpose: purpose.value,
      subject: subject.value,
      body: body.value
    })
    if (
      snapshot !==
      JSON.stringify({
        contactIds: selected.value,
        purpose: purpose.value,
        subject: subject.value,
        body: body.value
      })
    )
      throw new Error('The preview changed while loading. Preview again.')
    preview.value = result.preview
  })
}
async function suppress() {
  await run(async () => {
    await request('/suppressions', 'POST', {
      email: suppressionEmail.value,
      reason: suppressionReason.value
    })
    suppressionEmail.value = ''
    suppressionReason.value = ''
    await refresh()
    notice.value = 'Address suppressed across the email desk.'
  })
}
async function reauthenticate() {
  await run(async () => {
    const user = festivall_auth.currentUser
    if (!user?.email) throw new Error('Use the login page to sign in again.')
    await reauthenticateWithCredential(
      user,
      EmailAuthProvider.credential(user.email, password.value)
    )
    password.value = ''
    needsReauth.value = false
    notice.value = 'Identity verified. Review and retry your import.'
  })
}
watch(
  [rows, emailColumn, nameColumn, header, candidates, source, purpose, consent, evidence],
  () => {
    reviewed.value = false
    importPage.value = 1
  },
  { deep: true }
)
watch(
  [selected, purpose, subject, body],
  () => {
    preview.value = undefined
  },
  { deep: true }
)
watch(
  allowed,
  (value) => {
    if (value) void run(refresh)
    else {
      contacts.value = []
      selected.value = []
      rows.value = []
      candidates.value = []
      preview.value = undefined
      password.value = ''
      source.value = ''
      evidence.value = ''
      subject.value = ''
      body.value = ''
      manualEmail.value = ''
      manualName.value = ''
      suppressionEmail.value = ''
      suppressionReason.value = ''
    }
  },
  { immediate: true }
)
</script>

<template>
  <main class="festivall-admin email-desk">
    <header class="admin-banner">
      <RouterLink to="/dashboard" class="admin-brand" aria-label="Festivall dashboard">
        <img src="@/assets/images/festivall_emblem_white.png" class="admin-logo" alt="Festivall" />
      </RouterLink>
      <h1>Festivall Email Desk</h1>
      <RouterLink to="/dashboard">Dashboard</RouterLink>
    </header>
    <div class="admin-content">
      <p v-if="!allowed" class="notice notice--error">
        Restricted to the authorized operator.
        <RouterLink to="/login?redirect=/admin/email-desk">Sign in</RouterLink>
      </p>
      <template v-else>
        <p class="notice notice--info">
          PREVIEW ONLY. Live email campaigns, unsubscribe links, and delivery tracking are not
          implemented. No email will be sent.
        </p>
        <p v-if="error" role="alert" class="notice notice--error">{{ error }}</p>
        <p v-if="notice" role="status" class="notice notice--success">{{ notice }}</p>
        <form v-if="needsReauth" class="panel" @submit.prevent="reauthenticate">
          <h2>Verify identity</h2>
          <label
            >Password
            <input v-model="password" type="password" autocomplete="current-password" required
          /></label>
          <button :disabled="busy">Verify identity</button>
          <RouterLink to="/login?redirect=/admin/email-desk">Use login page instead</RouterLink>
        </form>
        <div :inert="busy ? true : undefined" :aria-busy="busy">
          <section class="panel">
            <h2>Import and review</h2>
            <p>
              CSV stays on this device until import. Consent must cover the selected purpose; an
              email address alone is not consent.
            </p>
            <label
              >CSV file <input type="file" accept=".csv,text/csv,.txt" @change="loadFile"
            /></label>
            <template v-if="rows.length">
              <label><input v-model="header" type="checkbox" /> First row is a header</label>
              <label
                >Email column
                <select v-model.number="emailColumn">
                  <option :value="-1">Choose column</option>
                  <option v-for="column in columns" :key="column.index" :value="column.index">
                    {{ column.name }}
                  </option>
                </select></label
              >
              <label
                >Name column
                <select v-model.number="nameColumn">
                  <option :value="-1">None</option>
                  <option v-for="column in columns" :key="column.index" :value="column.index">
                    {{ column.name }}
                  </option>
                </select></label
              >
              <button type="button" @click="rows = []">Remove CSV</button>
            </template>
            <form @submit.prevent="addManual">
              <label>Manual name <input v-model="manualName" maxlength="160" /></label>
              <label>Manual email <input v-model="manualEmail" type="email" required /></label>
              <button>Add to review</button>
            </form>
            <p>
              {{ allCandidates.length }} rows to review; {{ duplicateCount }} duplicates;
              {{ invalidCount }} invalid.
            </p>
            <ul>
              <li v-for="(row, index) in displayed" :key="index">
                {{ row.name || 'Unnamed' }} — {{ row.email || 'Missing email' }}
                <strong v-if="!isValidEmail(row.email) || row.name.length > 160">Invalid</strong>
              </li>
            </ul>
            <div class="actions">
              <button :disabled="importPage <= 1" @click="importPage--">Previous</button
              ><span>Page {{ importPage }} / {{ importPages }}</span
              ><button :disabled="importPage >= importPages" @click="importPage++">Next</button>
            </div>
            <button v-if="candidates.length" @click="candidates = []">Clear manual entries</button>
            <label>Source <input v-model="source" maxlength="100" /></label>
            <label
              >Purpose
              <select v-model="purpose">
                <option value="artist-outreach">Artist outreach</option>
                <option value="promotion">Promotional email</option>
              </select></label
            >
            <label
              >Consent
              <select v-model="consent">
                <option value="unknown">Unknown / ineligible</option>
                <option value="express">Express consent</option>
                <option value="withdrawn">Withdrawn / suppress</option>
              </select></label
            >
            <label
              >Consent evidence and scope <textarea v-model="evidence" maxlength="1000" />
            </label>
            <label
              ><input v-model="reviewed" type="checkbox" /> I reviewed every row and the consent
              evidence for this purpose.</label
            >
            <button :disabled="busy || !reviewed || !allCandidates.length" @click="importContacts">
              Import reviewed contacts
            </button>
          </section>
          <section class="panel">
            <h2>Contacts and preview</h2>
            <button :disabled="busy" @click="run(refresh)">Refresh contacts</button>
            <p>
              {{ contacts.length }} contacts loaded. A previous SMS consent does not grant email
              consent.
            </p>
            <ul class="contact-list">
              <li v-for="contact in contacts" :key="contact.id">
                <label
                  ><input v-model="selected" type="checkbox" :value="contact.id" />
                  {{ contact.name || 'Unnamed' }} — {{ contact.email }}</label
                >
                <small
                  >{{
                    contact.suppressed
                      ? 'Suppressed'
                      : contact.consents?.[purpose]?.status || 'unknown'
                  }}
                  · {{ contact.sources.join(', ') }}</small
                >
              </li>
            </ul>
            <label
              >Purpose
              <select v-model="purpose">
                <option value="artist-outreach">Artist outreach</option>
                <option value="promotion">Promotional email</option>
              </select></label
            >
            <label>Subject <input v-model="subject" maxlength="200" /></label>
            <label>Plain-text message <textarea v-model="body" maxlength="10000" rows="8" /></label>
            <button :disabled="busy || !selected.length" @click="makePreview">
              Preview eligibility
            </button>
            <div v-if="preview">
              <p>
                {{ preview.recipients.length }} eligible; {{ preview.excluded.length }} excluded.
                This is not a saved campaign.
              </p>
              <h3>Message preview</h3>
              <strong>{{ subject }}</strong>
              <pre>{{ body }}</pre>
              <ul>
                <li v-for="recipient in preview.recipients" :key="recipient.id">
                  {{ recipient.email }}
                </li>
              </ul>
              <p v-for="item in preview.excluded" :key="item.id">Excluded: {{ item.reason }}</p>
            </div>
          </section>
          <form class="panel" @submit.prevent="suppress">
            <h2>Suppress email address</h2>
            <p>This applies to all email purposes and cannot be undone by import.</p>
            <label>Email <input v-model="suppressionEmail" type="email" required /></label>
            <label>Reason <input v-model="suppressionReason" maxlength="500" required /></label>
            <button :disabled="busy">Suppress</button>
          </form>
        </div>
      </template>
    </div>
  </main>
</template>

<style scoped>
.email-desk label {
  display: block;
  margin: 0.75rem 0;
}
.email-desk input:not([type='checkbox']),
.email-desk select,
.email-desk textarea {
  display: block;
  width: 100%;
  max-width: 45rem;
}
.email-desk button {
  min-height: 44px;
  margin: 0.25rem;
}
.email-desk pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.contact-list {
  max-height: 28rem;
  overflow: auto;
  padding-left: 1rem;
}
.contact-list small {
  display: block;
}
</style>
