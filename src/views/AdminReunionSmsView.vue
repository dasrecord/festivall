<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth'
import { festivall_auth } from '@/firebase'
import { useReunionAdmin } from '@/composables/useReunionAdmin'
import { REUNION_FESTIVAL } from '@/config/festivalConfig'
import {
  DEFAULT_PACING,
  SMS_ADMIN_UID,
  SMS_RATE_TIME_ZONE,
  smsSegments
} from '../../functions/sms-policy.js'
import {
  parseSmsCsv,
  reviewSmsCandidates,
  detectSmsCsvLayout,
  MAX_CSV_BYTES,
  MAX_CSV_ROWS
} from '@/utils/smsCsv'
import {
  requestSms,
  SmsApiError,
  type SmsContact,
  type SmsCandidate,
  type SmsConsent,
  type SmsCampaign,
  type SmsInboxEntry,
  type SmsPlan,
  type SmsRecipient
} from '@/utils/smsApi'

const { currentUser } = useReunionAdmin()
const allowed = computed(() => currentUser.value?.uid === SMS_ADMIN_UID)
const tab = ref('contacts')
const tabs = ['contacts', 'import', 'campaign', 'status', 'inbox']
const busy = ref(false)
const error = ref('')
const notice = ref('')
const needsReauth = ref(false)
const password = ref('')
const contacts = ref<SmsContact[]>([])
const campaigns = ref<SmsCampaign[]>([])
const inbox = ref<SmsInboxEntry[]>([])
const worker = ref<{
  checkedAt: string
  reachable: boolean
  gatewayStatus: string
  mode: string
} | null>(null)
const blockers = ref<string[]>([])
const liveEnabled = ref(false)
const rate = ref<{ day: string; count: number; nextAt: string } | null>(null)
const globallyPaused = ref(false)
const selected = ref<string[]>([])
const sourceFilter = ref('')
const tagFilter = ref('')
const search = ref('')
const contactPage = ref(1)
const contactPageSize = 25
const selectionBatchSize = ref(25)
const sources = computed(() => [...new Set(contacts.value.flatMap((c) => c.sources))].sort())
const tags = computed(() => [...new Set(contacts.value.flatMap((c) => c.tags))].sort())
const filtered = computed(() =>
  contacts.value.filter(
    (c) =>
      (!sourceFilter.value || c.sources.includes(sourceFilter.value)) &&
      (!tagFilter.value || c.tags.includes(tagFilter.value)) &&
      `${c.name} ${c.phone}`.toLowerCase().includes(search.value.toLowerCase())
  )
)
const contactPages = computed(() => Math.max(1, Math.ceil(filtered.value.length / contactPageSize)))
const visibleContacts = computed(() =>
  filtered.value.slice(
    (contactPage.value - 1) * contactPageSize,
    contactPage.value * contactPageSize
  )
)
const consentContact = ref<SmsContact>()
const consentReview = ref<SmsConsent>({ status: 'express', evidence: '', consentedAt: '' })
const consentConfirmed = ref(false)
const suppressionPhone = ref('')
const suppressionReason = ref('')

const rawCsv = ref('')
const fileName = ref('')
const encoding = ref('utf-8')
const delimiter = ref('')
const hasHeader = ref(true)
const csvRows = ref<string[][]>([])
const nameColumn = ref(-1)
const phoneColumn = ref(-1)
const consentColumn = ref(-1)
const tagColumn = ref(-1)
const importSource = ref('')
const importCountry = ref('CA')
const importTags = ref('')
const importZone = ref('America/Regina')
const importConsent = ref<SmsConsent>({ status: 'unknown', evidence: '', consentedAt: '' })
const importReviewed = ref(false)
const firebaseSource = ref(REUNION_FESTIVAL.collections.participants)
const firebaseRows = ref<SmsCandidate[]>([])
const importKind = ref('csv')
const importPage = ref(1)
const importId = ref(crypto.randomUUID())
const savedRows = ref(new Set<number>())
const importResults = ref<
  { row: number; action: string; nameConflict: boolean; suppressed: boolean }[]
>([])
const csvColumns = computed(() =>
  Array.from({ length: Math.max(0, ...csvRows.value.map((r) => r.length)) }, (_, index) => ({
    index,
    label: hasHeader.value
      ? csvRows.value[0]?.[index] || `Column ${index + 1}`
      : `Column ${index + 1}`
  }))
)
const candidates = computed<SmsCandidate[]>(() => {
  if (importKind.value === 'firebase')
    return firebaseRows.value.map((row) => ({
      ...row,
      source: importSource.value || row.source,
      tags: [...new Set([...row.tags, ...splitTags(importTags.value)])],
      timeZone: importZone.value,
      consent:
        row.consent.status === 'withdrawn'
          ? row.consent
          : importConsent.value.status === 'express'
            ? { ...importConsent.value }
            : row.consent
    }))
  const data = hasHeader.value ? csvRows.value.slice(1) : csvRows.value
  return data.map((row, index) => {
    const columnConsent =
      consentColumn.value >= 0 ? (row[consentColumn.value] || '').trim().toLowerCase() : ''
    const withdrawn = ['stop', 'withdrawn', 'opted-out', 'no', 'false', '0'].includes(columnConsent)
    return {
      row: index + 1,
      name: nameColumn.value < 0 ? '' : row[nameColumn.value] || '',
      phone: phoneColumn.value < 0 ? '' : row[phoneColumn.value] || '',
      source: importSource.value,
      tags: splitTags(
        `${importTags.value},${tagColumn.value >= 0 ? row[tagColumn.value] || '' : ''}`
      ),
      timeZone: importZone.value,
      consent: withdrawn
        ? {
            status: 'withdrawn',
            evidence: 'CSV consent column indicates withdrawal.',
            consentedAt: ''
          }
        : { ...importConsent.value }
    }
  })
})
const candidateReview = computed(() =>
  reviewSmsCandidates(candidates.value, contacts.value, importCountry.value)
)
const importable = computed(() =>
  candidateReview.value.filter((row) => row.phone && !row.duplicate)
)
const visibleImportRows = computed(() =>
  candidateReview.value.slice((importPage.value - 1) * 20, importPage.value * 20)
)
const importPages = computed(() => Math.max(1, Math.ceil(candidateReview.value.length / 20)))

const title = ref('')
const variants = ref(['Hi {first_name}, Reunion updates are at https://festivall.ca/reunion'])
const footer = ref('Reunion / Festivall — https://festivall.ca. Reply STOP to stop SMS.')
const batchSize = ref(25)
const runs = ref(1)
const runGapHours = ref(24)
const startsAt = ref(new Date().toISOString().slice(0, 16))
const pacing = ref({ ...DEFAULT_PACING, days: [...DEFAULT_PACING.days] })
const plan = ref<SmsPlan>()
const previewPage = ref(1)
const reviewed = ref(false)
const campaignId = ref(crypto.randomUUID())
const activeCampaign = ref<SmsCampaign>()
const activeRecipients = ref<SmsRecipient[]>([])
const recipientCursor = ref<string | null>(null)
const activeInbox = ref<SmsInboxEntry>()
const replyDraft = ref('')
const replyReviewed = ref(false)
const workerFresh = computed(
  () => !!worker.value && Date.now() - Date.parse(worker.value.checkedAt) < 90000
)
const activeSequences = computed(() =>
  campaigns.value.filter(
    (c) => c.mode === 'live' && ['launching', 'running', 'paused'].includes(c.status)
  )
)
function progress(campaign: SmsCampaign) {
  return `Run ${campaign.currentRun || 1} of ${campaign.runs || 1}; ${campaign.eligibleCount} recipients per run`
}
function sentToday() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: SMS_RATE_TIME_ZONE }).format()
  return rate.value?.day === today ? rate.value.count : 0
}

function splitTags(value: string) {
  return [
    ...new Set(
      value
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ]
}
function openConsent(contact: SmsContact) {
  consentContact.value = contact
  consentReview.value = { ...contact.consent }
  consentConfirmed.value = false
}
function openInbox(entry: SmsInboxEntry) {
  activeInbox.value = entry
  replyDraft.value = entry.replyDraft
  replyReviewed.value = false
}
function date(value: string | null | undefined) {
  return value
    ? new Date(value).toLocaleString(undefined, { timeZone: pacing.value.timeZone })
    : '—'
}
function report(cause: unknown) {
  console.error(
    'Reunion SMS Desk operation failed:',
    cause instanceof Error ? cause.message : 'Unknown error'
  )
  error.value = cause instanceof Error ? cause.message : 'SMS Desk operation failed.'
  if (cause instanceof SmsApiError && cause.status === 428) needsReauth.value = true
}
async function operation(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    await action()
  } catch (cause) {
    report(cause)
  } finally {
    busy.value = false
  }
}
async function loadSummary() {
  const response = await requestSms()
  if (!allowed.value) throw new Error('Sign-in changed. SMS data was discarded.')
  if (!response.campaigns || !response.inbox || !response.liveBlockers)
    throw new Error('Incomplete SMS status response.')
  campaigns.value = response.campaigns
  inbox.value = response.inbox
  blockers.value = response.liveBlockers
  liveEnabled.value = response.liveEnabled === true
  rate.value = response.rate || null
  worker.value = response.worker || null
  globallyPaused.value = response.control?.paused === true
}
async function loadContacts() {
  const list: SmsContact[] = []
  let cursor: string | null = null
  do {
    const response = await requestSms(`/contacts${cursor ? `?cursor=${cursor}` : ''}`)
    if (!response.contacts) throw new Error('Invalid contact list response.')
    list.push(...response.contacts)
    cursor = response.nextCursor || null
    if (list.length > 20000)
      throw new Error(
        'More than 20,000 shared contacts. Narrow server-side contact browsing before loading this desk.'
      )
  } while (cursor)
  if (!allowed.value) throw new Error('Sign-in changed. Contact data was discarded.')
  contacts.value = list
  selected.value = selected.value.filter((id) => list.some((c) => c.id === id))
}
async function refresh() {
  await loadSummary()
  await loadContacts()
}
async function reauthenticate() {
  await operation(async () => {
    const user = festivall_auth.currentUser
    if (!user?.email || !user.providerData.some((p) => p.providerId === 'password'))
      throw new Error('Use the login page to sign in again with your account provider.')
    try {
      await reauthenticateWithCredential(
        user,
        EmailAuthProvider.credential(user.email, password.value)
      )
      await user.getIdToken(true)
      needsReauth.value = false
      notice.value = 'Identity verified. Review and retry the action.'
    } finally {
      password.value = ''
    }
  })
}
function toggleSelection(id: string) {
  if (!selected.value.includes(id) && selected.value.length >= 5000) {
    report(new Error('Select at most 5,000 contacts per campaign.'))
    return
  }
  selected.value = selected.value.includes(id)
    ? selected.value.filter((key) => key !== id)
    : [...selected.value, id]
}
function selectContacts(rows: SmsContact[]) {
  const next = [...new Set([...selected.value, ...rows.map((c) => c.id)])]
  if (next.length > 5000) {
    report(
      new Error('Select at most 5,000 contacts per campaign. Use smaller source/tag selections.')
    )
    return
  }
  selected.value = next
}
function selectNextBatch() {
  if (
    !Number.isInteger(selectionBatchSize.value) ||
    selectionBatchSize.value < 1 ||
    selectionBatchSize.value > 500
  ) {
    report(new Error('Selection batch size must be an integer from 1 to 500.'))
    return
  }
  selectContacts(
    filtered.value
      .filter((contact) => !selected.value.includes(contact.id))
      .slice(0, selectionBatchSize.value)
  )
}
async function readFile(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) return
  const file = input.files[0]
  await operation(async () => {
    if (file.size > MAX_CSV_BYTES) throw new Error('CSV must be at most 5 MiB.')
    const decoded = new TextDecoder(encoding.value, { fatal: true }).decode(
      await file.arrayBuffer()
    )
    const result = parseSmsCsv(decoded, delimiter.value)
    rawCsv.value = decoded
    fileName.value = file.name
    csvRows.value = result.rows
    const layout = detectSmsCsvLayout(result.rows)
    hasHeader.value = layout.hasHeader
    nameColumn.value = layout.nameColumn
    phoneColumn.value = layout.phoneColumn
    consentColumn.value = -1
    tagColumn.value = -1
    importSource.value = file.name.replace(/\.csv$/i, '').slice(0, 100)
    importKind.value = 'csv'
    notice.value = 'File parsed locally. Map columns and review before anything is uploaded.'
  })
  input.value = ''
}
function reparse() {
  try {
    const result = parseSmsCsv(rawCsv.value, delimiter.value)
    csvRows.value = result.rows
    nameColumn.value = -1
    phoneColumn.value = -1
    consentColumn.value = -1
    tagColumn.value = -1
  } catch (cause) {
    report(cause)
  }
}
async function loadFirebase() {
  await operation(async () => {
    const response = await requestSms('/firebase-source', 'POST', { source: firebaseSource.value })
    if (!allowed.value) throw new Error('Sign-in changed. Source data was discarded.')
    if (!response.candidates) throw new Error('Invalid Firebase source response.')
    firebaseRows.value = response.candidates.map((row, index) => ({ ...row, row: index + 1 }))
    importSource.value = firebaseSource.value
    importKind.value = 'firebase'
    notice.value = 'Firebase records loaded for review. Missing consent remains unknown.'
  })
}
watch(
  () => importConsent.value.status,
  (status) => {
    if (status !== 'express' || importConsent.value.evidence.trim()) return
    const date = new Date().toISOString().slice(0, 10)
    importConsent.value.evidence = `Preconsented import "${importSource.value || 'CSV list'}": operator attests every row has express SMS consent for Reunion messages (attested ${date}).`
  }
)

async function importContacts() {
  await operation(async () => {
    if (!importReviewed.value) throw new Error('Confirm column mapping and consent review first.')
    if (candidates.value.length > MAX_CSV_ROWS)
      throw new Error('Import supports up to 5,000 contacts.')
    const rows = importable.value.map(({ candidate, phone }) => ({
      ...candidate,
      phone,
      country: importCountry.value
    }))
    if (!rows.length) throw new Error('No valid rows to import.')
    const allResults = [...importResults.value]
    for (let index = 0; index < rows.length; index += 50) {
      const chunk = rows.slice(index, index + 50)
      const response = await requestSms('/imports', 'POST', {
        importId: importId.value,
        chunk: index / 50,
        reviewed: true,
        rows: chunk
      })
      if (!response.results)
        throw new Error('Import chunk was not confirmed. Retry without changing the mapping.')
      response.results.forEach((result) => {
        if (!savedRows.value.has(result.row)) allResults.push(result)
        savedRows.value.add(result.row)
      })
      importResults.value = [...allResults]
      notice.value = `${savedRows.value.size} rows confirmed.`
    }
    await loadContacts()
    notice.value = `Import complete: ${allResults.length} rows confirmed, ${allResults.filter((r) => r.suppressed).length} suppressed, ${allResults.filter((r) => r.nameConflict).length} name conflicts (existing names preserved).`
  })
}
function campaignInput() {
  return {
    title: title.value,
    variants: variants.value,
    footer: footer.value,
    contactIds: selected.value,
    batchSize: batchSize.value,
    startsAt: new Date(`${startsAt.value}:00Z`).toISOString(),
    runs: runs.value,
    runGapHours: runGapHours.value,
    pacing: pacing.value
  }
}
async function preview() {
  await operation(async () => {
    const response = await requestSms('/preview', 'POST', campaignInput())
    if (!allowed.value) throw new Error('Sign-in changed. Preview was discarded.')
    if (!response.plan) throw new Error('Preview was not returned.')
    plan.value = response.plan
    campaignId.value = crypto.randomUUID()
    previewPage.value = 1
    reviewed.value = false
    notice.value =
      'Server-side preview checks current consent and shared suppressions. No SMS sent.'
  })
}
async function dryRun() {
  await operation(async () => {
    if (!plan.value || !reviewed.value)
      throw new Error('Preview and explicitly review this campaign first.')
    const response = await requestSms('/campaigns', 'POST', {
      ...campaignInput(),
      id: campaignId.value,
      mode: 'dry-run',
      reviewed: true,
      previewFingerprint: plan.value.fingerprint
    })
    if (!response.campaign)
      throw new Error('Dry run was not confirmed. Refresh or retry without changing the campaign.')
    activeCampaign.value = response.campaign
    await loadSummary()
    await openCampaign(response.campaign.id)
    tab.value = 'status'
    notice.value = liveEnabled.value
      ? 'Review saved. Zero SMS sent yet. Press Start sending when you are ready.'
      : 'Shared dry-run history saved. Zero SMS sent. Live sending remains disabled.'
  })
}
async function openCampaign(id: string) {
  const response = await requestSms(`/campaigns/${id}`)
  if (!allowed.value) throw new Error('Sign-in changed. Campaign data was discarded.')
  if (!response.campaign || !response.recipients) throw new Error('Invalid campaign details.')
  activeCampaign.value = response.campaign
  activeRecipients.value = response.recipients
  recipientCursor.value = response.nextCursor || null
}
async function moreRecipients() {
  if (!activeCampaign.value || !recipientCursor.value) return
  const response = await requestSms(
    `/campaigns/${activeCampaign.value.id}?cursor=${recipientCursor.value}`
  )
  if (!response.recipients) throw new Error('Invalid recipient page.')
  activeRecipients.value.push(...response.recipients)
  recipientCursor.value = response.nextCursor || null
}
async function campaignAction(action: string, id = activeCampaign.value?.id) {
  if (!id) return
  if (
    action === 'cancel' &&
    liveEnabled.value &&
    !window.confirm(
      'End this sequence? No further messages will be sent. Messages already sent cannot be recalled.'
    )
  )
    return
  await operation(async () => {
    if (!(await requestSms(`/campaigns/${id}`, 'POST', { action, reviewed: true })).ok)
      throw new Error('Campaign action was not confirmed.')
    await loadSummary()
    if (activeCampaign.value?.id === id) await openCampaign(id)
    notice.value =
      action === 'resume'
        ? campaigns.value.find((c) => c.id === id)?.mode === 'live'
          ? 'Sequence resumed.'
          : 'Dry-run review resumed. No sending was enabled.'
        : `Campaign ${action} recorded.`
  })
}
async function launchCampaign(id = activeCampaign.value?.id) {
  if (!id) return
  await operation(async () => {
    if (!(await requestSms(`/campaigns/${id}`, 'POST', { action: 'launch', reviewed: true })).ok)
      throw new Error('Launch was not confirmed. Refresh before retrying.')
    await loadSummary()
    if (activeCampaign.value?.id === id) await openCampaign(id)
    notice.value =
      'Sequence started. The home-server worker releases one message at a time under your pacing limits.'
  })
}
async function clearPause() {
  await operation(async () => {
    if (!(await requestSms('/emergency-pause', 'POST', { clear: true, reviewed: true })).ok)
      throw new Error('Clearing the pause was not confirmed.')
    globallyPaused.value = false
    notice.value = 'Global pause cleared. Running sequences resume under their pacing limits.'
  })
}
async function emergencyPause() {
  // Pause is independent of long-running UI operations.
  try {
    if (!(await requestSms('/emergency-pause', 'POST')).ok)
      throw new Error('Emergency pause was not confirmed.')
    globallyPaused.value = true
    notice.value =
      'Global pause saved. No future dispatch is permitted; already-transmitted SMS cannot be recalled.'
  } catch (cause) {
    report(cause)
  }
}
async function suppress() {
  await operation(async () => {
    if (
      !(
        await requestSms('/suppressions', 'POST', {
          phone: suppressionPhone.value,
          reason: suppressionReason.value
        })
      ).ok
    )
      throw new Error('Suppression was not confirmed.')
    suppressionPhone.value = ''
    suppressionReason.value = ''
    await loadContacts()
    notice.value = 'Shared suppression saved. Reimports cannot clear it.'
  })
}
async function saveConsent() {
  await operation(async () => {
    if (!consentContact.value || !consentConfirmed.value)
      throw new Error('Review consent evidence before saving.')
    if (
      !(
        await requestSms(`/contacts/${consentContact.value.id}/consent`, 'POST', {
          consent: consentReview.value,
          reviewed: true
        })
      ).ok
    )
      throw new Error('Consent review was not confirmed.')
    consentContact.value = undefined
    await loadContacts()
    notice.value = 'Consent review recorded.'
  })
}
async function saveReply() {
  await operation(async () => {
    if (!activeInbox.value || !replyReviewed.value) throw new Error('Review the reply first.')
    if (
      !(
        await requestSms(`/inbox/${activeInbox.value.id}`, 'POST', {
          replyDraft: replyDraft.value,
          reviewed: true
        })
      ).ok
    )
      throw new Error('Reply draft was not confirmed.')
    await loadSummary()
    activeInbox.value = undefined
    notice.value = 'Reviewed reply draft saved. It was NOT sent.'
  })
}
watch([sourceFilter, tagFilter, search], () => {
  contactPage.value = 1
})
watch(
  [selected, title, variants, footer, batchSize, startsAt, pacing],
  () => {
    plan.value = undefined
    reviewed.value = false
    campaignId.value = crypto.randomUUID()
  },
  { deep: true }
)
watch(
  [
    csvRows,
    hasHeader,
    nameColumn,
    phoneColumn,
    consentColumn,
    tagColumn,
    importSource,
    importTags,
    importCountry,
    importConsent,
    importZone,
    firebaseRows
  ],
  () => {
    importReviewed.value = false
    importId.value = crypto.randomUUID()
    savedRows.value = new Set()
    importResults.value = []
    importPage.value = 1
  },
  { deep: true }
)
watch(
  allowed,
  (value) => {
    if (value) void operation(refresh)
    else {
      contacts.value = []
      campaigns.value = []
      inbox.value = []
      selected.value = []
      rawCsv.value = ''
      csvRows.value = []
      firebaseRows.value = []
      plan.value = undefined
      activeCampaign.value = undefined
      activeRecipients.value = []
      activeInbox.value = undefined
      password.value = ''
    }
  },
  { immediate: true }
)
let ticks = 0
const timer = setInterval(() => {
  // Poll faster only while a sequence is running; each refresh reads the latest 50 campaigns.
  if (ticks++ % 2 && !activeSequences.value.length) return
  if (allowed.value && !busy.value && tab.value === 'status')
    void operation(async () => {
      await loadSummary()
      if (activeCampaign.value) await openCampaign(activeCampaign.value.id)
    })
}, 15000)
onUnmounted(() => {
  clearInterval(timer)
  password.value = ''
})
</script>

<template>
  <main class="festivall-admin sms-desk">
    <header class="admin-banner">
      <RouterLink to="/dashboard" class="admin-brand" aria-label="Festivall dashboard">
        <img src="@/assets/images/festivall_emblem_white.png" class="admin-logo" alt="Festivall" />
      </RouterLink>
      <h1>Reunion SMS Desk</h1>
      <RouterLink to="/dashboard">Dashboard</RouterLink>
    </header>
    <div class="admin-content">
      <p v-if="!allowed" class="notice notice--error">
        This desk is restricted to the authorized Reunion SMS operator.
        <RouterLink to="/login?redirect=/admin/reunion-sms">Sign in</RouterLink>
      </p>
      <template v-else>
        <div class="sms-safety">
          <span>{{
            liveEnabled
              ? 'LIVE SENDING ON · only launched, reviewed campaigns send'
              : 'DRY RUN ONLY · No live SMS dispatch'
          }}</span>
          <button class="button--danger" @click="emergencyPause">Emergency pause</button>
        </div>
        <p v-if="globallyPaused" class="notice notice--info">
          Global pause is active. Nothing is sent while it is on, but previews and reviews still
          work.
          <button v-if="liveEnabled" :disabled="busy" @click="clearPause">Clear pause</button>
        </p>
        <p class="intro">
          Choose contacts, review consent and personalized text, then save a review
          {{ liveEnabled ? 'and start sending from the Status tab' : '(dry run only)' }}. Shared
          records live in Reunion Firebase, not this device.
        </p>
        <p v-if="error" role="alert" class="notice notice--error">{{ error }}</p>
        <p v-if="notice" role="status" class="notice notice--success">{{ notice }}</p>
        <section v-if="needsReauth" class="panel" aria-label="Verify identity">
          <h2>Verify identity</h2>
          <p>
            Sensitive actions require sign-in within the last 10 minutes. Your password goes only to
            Firebase Authentication.
          </p>
          <form @submit.prevent="reauthenticate">
            <label
              >Password<input
                v-model="password"
                type="password"
                autocomplete="current-password"
                required
            /></label>
            <div class="actions">
              <button :disabled="busy">Verify identity</button
              ><RouterLink to="/login?redirect=/admin/reunion-sms">Use login page</RouterLink>
            </div>
          </form>
        </section>
        <nav class="sms-tabs" aria-label="SMS Desk sections">
          <button
            v-for="item in tabs"
            :key="item"
            :aria-current="tab === item ? 'page' : undefined"
            @click="tab = item"
          >
            {{ item }}
          </button>
          <button :disabled="busy" @click="operation(refresh)">Refresh</button>
        </nav>

        <div :inert="busy ? true : undefined" :aria-busy="busy">
          <section v-if="tab === 'contacts'" class="panel">
            <h2>Shared contacts · {{ contacts.length }}</h2>
            <div class="sms-fields">
              <label
                >Search<input v-model="search" type="search" placeholder="Name or phone"
              /></label>
              <label
                >Source<select v-model="sourceFilter">
                  <option value="">All sources</option>
                  <option v-for="source in sources" :key="source">{{ source }}</option>
                </select></label
              >
              <label
                >Tag<select v-model="tagFilter">
                  <option value="">All tags</option>
                  <option v-for="tag in tags" :key="tag">{{ tag }}</option>
                </select></label
              >
              <label
                >Selection batch size<input
                  v-model.number="selectionBatchSize"
                  type="number"
                  min="1"
                  max="500"
              /></label>
            </div>
            <div class="actions">
              <button @click="selectNextBatch">Select next batch</button>
              <button @click="selectContacts(visibleContacts)">
                Select this page ({{ visibleContacts.length }})
              </button>
              <button @click="selectContacts(filtered)">
                Select all matching ({{ filtered.length }})
              </button>
              <button @click="selected = []">Clear selection</button>
              <span>{{ selected.length }} selected; exclusions checked in preview</span>
              <button
                class="button--primary"
                :disabled="!selected.length"
                @click="tab = 'campaign'"
              >
                Compose campaign
              </button>
            </div>
            <ul class="sms-cards">
              <li v-for="contact in visibleContacts" :key="contact.id">
                <label class="sms-check"
                  ><input
                    type="checkbox"
                    :checked="selected.includes(contact.id)"
                    @change="toggleSelection(contact.id)"
                  />
                  <span
                    ><strong>{{ contact.name || 'Unnamed contact' }}</strong
                    ><br />{{ contact.phone }}</span
                  >
                </label>
                <span class="badge">{{
                  contact.suppressed ? 'SUPPRESSED' : contact.consent.status
                }}</span>
                <small>{{ contact.sources.join(', ') }} · {{ contact.tags.join(', ') }}</small>
                <button :disabled="contact.suppressed" @click="openConsent(contact)">
                  Review consent
                </button>
              </li>
            </ul>
            <p v-if="!filtered.length">
              No matching contacts. Import a CSV or review a Firebase source.
            </p>
            <div class="actions">
              <button :disabled="contactPage <= 1" @click="contactPage--">Previous</button
              ><span>Page {{ contactPage }} / {{ contactPages }}</span
              ><button :disabled="contactPage >= contactPages" @click="contactPage++">Next</button>
            </div>
            <section v-if="consentContact" class="panel">
              <h3>Consent review: {{ consentContact.name }} · {{ consentContact.phone }}</h3>
              <label
                >Status<select v-model="consentReview.status">
                  <option value="unknown">Unknown / not eligible</option>
                  <option value="express">Express consent</option>
                </select></label
              >
              <label
                >Evidence / source and scope<textarea
                  v-model="consentReview.evidence"
                  maxlength="1000"
                  placeholder="How consent was given, what it covered, and where the evidence can be found"
                />
              </label>
              <label
                >Original consent date, if known<input
                  v-model="consentReview.consentedAt"
                  type="date"
              /></label>
              <label class="sms-check"
                ><input v-model="consentConfirmed" type="checkbox" />I reviewed this evidence; this
                is not inferred from possession of a phone number.</label
              >
              <div class="actions">
                <button :disabled="busy || !consentConfirmed" @click="saveConsent">
                  Save reviewed consent</button
                ><button @click="consentContact = undefined">Close</button>
              </div>
            </section>
            <h3>Add a shared opt-out</h3>
            <form @submit.prevent="suppress">
              <div class="sms-fields">
                <label>Phone<input v-model="suppressionPhone" type="tel" required /></label
                ><label>Reason<input v-model="suppressionReason" maxlength="500" required /></label>
              </div>
              <div class="actions">
                <button class="button--danger" :disabled="busy">Suppress number</button>
              </div>
            </form>
          </section>

          <section v-if="tab === 'import'" class="panel">
            <h2>Import and review</h2>
            <p>
              Up to 5 MiB / 5,000 rows per file. Quoted fields and multiline CSV are supported.
              Mapping is explicit; no fixed layout is assumed.
            </p>
            <div class="sms-fields">
              <label
                >Encoding<select v-model="encoding">
                  <option value="utf-8">UTF-8</option>
                  <option value="windows-1252">Windows-1252</option>
                  <option value="utf-16le">UTF-16 little-endian</option>
                </select></label
              >
              <label
                >Delimiter<select v-model="delimiter" @change="rawCsv && reparse()">
                  <option value="">Auto-detect</option>
                  <option value=",">Comma</option>
                  <option value=";">Semicolon</option>
                  <option :value="'\t'">Tab</option>
                  <option value="|">Pipe</option>
                </select></label
              >
              <label
                >Choose local CSV<input
                  type="file"
                  accept=".csv,text/csv,.txt"
                  :disabled="busy"
                  @change="readFile"
              /></label>
              <label
                >Firebase source<input v-model="firebaseSource" placeholder="participants_2027"
              /></label>
            </div>
            <div class="actions">
              <button :disabled="busy" @click="loadFirebase">Load Firebase source for review</button
              ><span>{{ importKind === 'csv' ? fileName : firebaseSource }}</span>
            </div>
            <template v-if="csvRows.length || firebaseRows.length">
              <template v-if="importKind === 'csv'">
                <label class="sms-check"
                  ><input v-model="hasHeader" type="checkbox" />First row is a header</label
                >
                <div class="sms-fields">
                  <label
                    >Name column<select v-model="nameColumn">
                      <option :value="-1">No name column</option>
                      <option v-for="col in csvColumns" :key="col.index" :value="col.index">
                        {{ col.label }}
                      </option>
                    </select></label
                  >
                  <label
                    >Phone column<select v-model="phoneColumn">
                      <option :value="-1">Choose a column</option>
                      <option v-for="col in csvColumns" :key="col.index" :value="col.index">
                        {{ col.label }}
                      </option>
                    </select></label
                  >
                  <label
                    >Consent / withdrawal column<select v-model="consentColumn">
                      <option :value="-1">No consent column</option>
                      <option v-for="col in csvColumns" :key="col.index" :value="col.index">
                        {{ col.label }}
                      </option>
                    </select></label
                  >
                  <label
                    >Tags column<select v-model="tagColumn">
                      <option :value="-1">No tags column</option>
                      <option v-for="col in csvColumns" :key="col.index" :value="col.index">
                        {{ col.label }}
                      </option>
                    </select></label
                  >
                </div>
                <details>
                  <summary>Raw row preview (first 5 rows)</summary>
                  <pre>{{
                    csvRows
                      .slice(0, 5)
                      .map((row) => JSON.stringify(row))
                      .join('\n')
                  }}</pre>
                </details>
              </template>
              <div class="sms-fields">
                <label>Shared source label<input v-model="importSource" maxlength="100" /></label>
                <label>Additional tags (comma-separated)<input v-model="importTags" /></label>
                <label
                  >Local-number country<select v-model="importCountry">
                    <option value="CA">Canada</option>
                    <option value="US">United States</option>
                  </select></label
                >
                <label
                  >Contact time zone<input v-model="importZone" placeholder="America/Regina"
                /></label>
                <label
                  >Consent for this list<select v-model="importConsent.status">
                    <option value="unknown">Unknown / review only (not sendable)</option>
                    <option value="express">Preconsented: all rows have express SMS consent</option>
                  </select></label
                >
                <label
                  >Original consent date, if known<input
                    v-model="importConsent.consentedAt"
                    type="date"
                /></label>
              </div>
              <label
                >Consent evidence / source / scope<textarea
                  v-model="importConsent.evidence"
                  maxlength="1000"
                  placeholder="Record where consent came from, what messages it covers, and how evidence can be verified."
                />
              </label>
              <p>
                CSV “yes” alone does not establish consent. “No”, “false”, “STOP”, or “withdrawn”
                preserves suppression. Existing shared withdrawals always win.
              </p>
              <p>
                <strong>{{ candidates.length }}</strong> rows ·
                <strong>{{ importable.length }}</strong> importable ·
                {{ candidateReview.filter((r) => !r.phone).length }} invalid ·
                {{ candidateReview.filter((r) => r.duplicate).length }} file duplicates ·
                {{ candidateReview.filter((r) => r.suppressed).length }} suppressed
              </p>
              <ul class="sms-cards">
                <li v-for="row in visibleImportRows" :key="row.candidate.row">
                  <strong
                    >Row {{ row.candidate.row }} · {{ row.candidate.name || 'Unnamed' }}</strong
                  ><span>{{ row.candidate.phone || '(no phone)' }} → {{ row.phone || 'INVALID' }}</span
                  ><span>{{ !row.phone && phoneColumn < 0 ? 'Choose the phone column above' : row.issue }}</span
                  ><small
                    >Consent: {{ row.candidate.consent.status }} ·
                    {{ row.candidate.consent.evidence || 'No evidence recorded' }}</small
                  >
                </li>
              </ul>
              <div class="actions">
                <button :disabled="importPage <= 1" @click="importPage--">Previous</button
                ><span>{{ importPage }} / {{ importPages }}</span
                ><button :disabled="importPage >= importPages" @click="importPage++">Next</button>
              </div>
              <label class="sms-check"
                ><input v-model="importReviewed" type="checkbox" :disabled="busy" />I reviewed the
                mapping, exclusions, and consent evidence. Unknown contacts may be stored but cannot
                be sent campaigns.</label
              >
              <div class="actions">
                <button
                  class="button--primary"
                  :disabled="busy || !importReviewed || !importable.length"
                  @click="importContacts"
                >
                  {{
                    savedRows.size ? 'Retry / finish import' : 'Import reviewed contacts'
                  }}</button
                ><span>{{ savedRows.size }} rows confirmed</span>
              </div>
              <p v-if="importResults.some((r) => r.nameConflict)">
                Name conflicts preserved the existing shared names. Review those contacts before
                composing.
              </p>
            </template>
          </section>

          <section v-if="tab === 'campaign'" class="panel">
            <h2>Campaign · {{ selected.length }} selected</h2>
            <div class="sms-fields">
              <label>Title<input v-model="title" maxlength="100" /></label
              ><label
                >Recipients per batch<input
                  v-model.number="batchSize"
                  type="number"
                  min="1"
                  max="500" /></label
              ><label>Start time (UTC)<input v-model="startsAt" type="datetime-local" /></label
              ><label
                >Number of runs<input v-model.number="runs" type="number" min="1" max="10"
              /></label>
              <label
                >Hours between runs<input
                  v-model.number="runGapHours"
                  type="number"
                  min="1"
                  max="720"
                  :disabled="runs < 2"
              /></label>
            </div>
            <p>
              A run is one pass through the audience. With several runs each person gets the message
              again after the gap, rotating through your variants. A STOP at any point ends their
              messages.
            </p>
            <p>
              Personalization: <code>{name}</code> and <code>{first_name}</code>. Missing names use
              “friend”. Variants rotate deterministically, not to avoid carrier limits.
            </p>
            <div v-for="(_, index) in variants" :key="index">
              <label
                >Variant {{ index + 1
                }}<textarea v-model="variants[index]" rows="4" maxlength="1000" />
              </label>
              <div class="actions">
                <span
                  >{{ smsSegments(variants[index]).encoding }} · body
                  {{ smsSegments(variants[index]).segments }} segment(s), before
                  personalization/footer</span
                ><button v-if="variants.length > 1" @click="variants.splice(index, 1)">
                  Remove variant
                </button>
              </div>
            </div>
            <button :disabled="variants.length >= 4" @click="variants.push('')">Add variant</button>
            <label
              >Sender identification and STOP footer<textarea
                v-model="footer"
                maxlength="500"
                rows="3"
              />
            </label>
            <p>
              Before live use, review required sender/contact information, including a valid mailing
              address or compliant accessible identification link. The default footer is not a
              compliance certification.
            </p>
            <h3>Operator-controlled pacing</h3>
            <p>
              These preview defaults are not TELUS-approved limits. Quiet hours and window caps can
              make actual spacing exceed the maximum configured delay.
            </p>
            <div class="sms-fields">
              <label
                >Minimum delay (seconds)<input
                  v-model.number="pacing.minDelaySeconds"
                  type="number"
                  min="1"
                  max="86400"
              /></label>
              <label
                >Maximum delay (seconds)<input
                  v-model.number="pacing.maxDelaySeconds"
                  type="number"
                  min="1"
                  max="86400"
              /></label>
              <label
                >Maximum messages / window<input
                  v-model.number="pacing.maxMessages"
                  type="number"
                  min="1"
                  max="500"
              /></label>
              <label
                >Maximum SMS segments / window<input
                  v-model.number="pacing.maxSegments"
                  type="number"
                  min="1"
                  max="1000"
              /></label>
              <label
                >Maximum messages / day<input
                  v-model.number="pacing.dailyLimit"
                  type="number"
                  min="1"
                  max="500"
              /></label>
              <label
                >Window (minutes)<input
                  v-model.number="pacing.windowMinutes"
                  type="number"
                  min="1"
                  max="1440"
              /></label>
              <label
                >Sending time zone<input v-model="pacing.timeZone" placeholder="America/Regina"
              /></label>
              <label
                >Start hour (0–23)<input
                  v-model.number="pacing.startHour"
                  type="number"
                  min="0"
                  max="23"
              /></label>
              <label
                >End hour, exclusive (1–24)<input
                  v-model.number="pacing.endHour"
                  type="number"
                  min="1"
                  max="24"
              /></label>
            </div>
            <fieldset>
              <legend>Sending days (in campaign and contact time zones)</legend>
              <label
                v-for="(day, index) in ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']"
                :key="day"
                class="sms-check"
                ><input v-model="pacing.days" type="checkbox" :value="index" />{{ day }}</label
              >
            </fieldset>
            <div class="actions">
              <button :disabled="busy || !selected.length" @click="preview">
                Preview current contacts and exclusions
              </button>
            </div>
            <section v-if="plan" class="panel">
              <h3>Review personalized output</h3>
              <p>
                {{ plan.selectedCount }} selected · {{ plan.eligibleCount }} eligible ·
                {{ plan.excluded.length }} excluded · {{ plan.batchCount }} batches of up to
                {{ plan.batchSize }} · {{ plan.segmentCount }} SMS segments
              </p>
              <p>
                Estimated completion: {{ date(plan.estimatedEarliest) }} –
                {{ date(plan.estimatedLatest) }} ({{ pacing.timeZone }}). Estimate assumes an online
                phone, no competing campaigns/replies, no retries, and available carrier quota; it
                is not a delivery guarantee.
              </p>
              <ul v-if="plan.excluded.length">
                <li
                  v-for="reason in [...new Set(plan.excluded.map((e) => e.reason))]"
                  :key="reason"
                >
                  {{ reason }}: {{ plan.excluded.filter((e) => e.reason === reason).length }}
                </li>
              </ul>
              <ul class="sms-cards">
                <li
                  v-for="recipient in plan.recipients.slice(
                    (previewPage - 1) * 10,
                    previewPage * 10
                  )"
                  :key="recipient.contactId"
                >
                  <strong>{{ recipient.name || 'Unnamed' }} · {{ recipient.phone }}</strong
                  ><small
                    >Batch {{ recipient.batch }} · Variant {{ recipient.variantIndex + 1 }} ·
                    {{ recipient.encoding }} · {{ recipient.segments }} segment(s)</small
                  >
                  <pre class="sms-message">{{ recipient.message }}</pre>
                </li>
              </ul>
              <div class="actions">
                <button :disabled="previewPage <= 1" @click="previewPage--">
                  Previous previews</button
                ><span
                  >{{ previewPage }} /
                  {{ Math.max(1, Math.ceil(plan.recipients.length / 10)) }}</span
                ><button
                  :disabled="previewPage * 10 >= plan.recipients.length"
                  @click="previewPage++"
                >
                  Next previews
                </button>
              </div>
              <details>
                <summary>Longest rendered messages</summary>
                <pre
                  v-for="recipient in [...plan.recipients]
                    .sort((a, b) => b.message.length - a.message.length)
                    .slice(0, 3)"
                  :key="recipient.contactId"
                  class="sms-message"
                  >{{ recipient.name }} · {{ recipient.segments }} segments: {{
                    recipient.message
                  }}</pre
                >
              </details>
              <label class="sms-check"
                ><input v-model="reviewed" type="checkbox" />I reviewed the variants,
                personalization, consent exclusions, batch sizes, segment counts, and schedule. Save
                a DRY RUN; do not send.</label
              >
              <div class="actions">
                <button
                  class="button--primary"
                  :disabled="busy || !reviewed || !plan.eligibleCount"
                  @click="dryRun"
                >
                  Save shared dry run — 0 SMS</button
                ><span v-if="liveEnabled"
                  >Saving sends nothing. Start sending from the Status tab.</span
                >
              </div>
            </section>
          </section>

          <section v-if="tab === 'status'" class="panel">
            <h2>Campaign status</h2>
            <section v-if="liveEnabled" class="panel" aria-label="Active sequences">
              <h3>Active sequences · {{ activeSequences.length }}</h3>
              <p v-if="!activeSequences.length">No sequence is running.</p>
              <ul class="sms-cards">
                <li v-for="campaign in activeSequences" :key="campaign.id">
                  <strong>{{ campaign.title }} · {{ campaign.status }}</strong>
                  <span>{{ progress(campaign) }}</span>
                  <small
                    >{{ campaign.sentCount }} gateway-accepted ·
                    {{ campaign.failedCount || 0 }} rejected ·
                    {{ campaign.skippedCount || 0 }} skipped (opt-out) ·
                    {{ campaign.unknownCount || 0 }} unconfirmed · {{ sentToday() }} of
                    {{ campaign.pacing.dailyLimit }} attempts today (all sequences, Regina time) ·
                    last acceptance {{ date(campaign.lastSentAt) }}</small
                  >
                  <small v-if="campaign.pauseReason" role="alert">{{ campaign.pauseReason }}</small>
                  <div class="actions">
                    <button
                      v-if="campaign.status === 'running'"
                      :disabled="busy"
                      @click="campaignAction('pause', campaign.id)"
                    >
                      Pause sequence
                    </button>
                    <button
                      v-if="campaign.status === 'paused'"
                      :disabled="busy"
                      @click="campaignAction('resume', campaign.id)"
                    >
                      Resume sequence
                    </button>
                    <button
                      class="button--danger"
                      :disabled="busy"
                      @click="campaignAction('cancel', campaign.id)"
                    >
                      End sequence
                    </button>
                  </div>
                </li>
              </ul>
            </section>
            <p>
              Worker: {{ workerFresh ? worker?.gatewayStatus : 'offline / heartbeat stale' }} ·
              {{ worker?.mode || 'not configured' }}<br />Last check: {{ date(worker?.checkedAt) }}.
              Status refreshes every 30 seconds while this screen is open.
            </p>
            <details v-if="!liveEnabled">
              <summary>Live-send readiness blockers</summary>
              <ul>
                <li v-for="blocker in blockers" :key="blocker">{{ blocker }}</li>
              </ul>
            </details>
            <p>
              Latest 50 campaigns plus active sequences. A completed dry run means previews were
              saved, not that SMS were sent.
            </p>
            <ul class="sms-cards">
              <li v-for="campaign in campaigns" :key="campaign.id">
                <strong>{{ campaign.title }}</strong
                ><span
                  >{{ campaign.status }} · {{ campaign.eligibleCount }} eligible ·
                  {{ campaign.sentCount }} sent</span
                ><button :disabled="busy" @click="operation(() => openCampaign(campaign.id))">
                  Open campaign
                </button>
              </li>
            </ul>
            <section v-if="activeCampaign" class="panel">
              <h3>{{ activeCampaign.title }} · {{ activeCampaign.status }}</h3>
              <p>
                {{ activeCampaign.mode }} · {{ activeCampaign.sentCount }} sent ·
                {{ activeCampaign.segmentCount }} planned segments ·
                {{ activeCampaign.excluded.length }} excluded · {{ activeCampaign.runs || 1 }}
                run(s)
              </p>
              <div class="actions">
                <button
                  v-if="
                    ['dry-run-complete', 'launching'].includes(activeCampaign.status) && liveEnabled
                  "
                  class="button--primary"
                  :disabled="busy || globallyPaused"
                  @click="launchCampaign()"
                >
                  Start sending
                </button>
                <button
                  :disabled="
                    busy || !['dry-run-complete', 'running'].includes(activeCampaign.status)
                  "
                  @click="campaignAction('pause')"
                >
                  {{ activeCampaign.mode === 'live' ? 'Pause sequence' : 'Pause review' }}
                </button>
                <button
                  :disabled="busy || activeCampaign.status !== 'paused'"
                  @click="campaignAction('resume')"
                >
                  {{ activeCampaign.mode === 'live' ? 'Resume sequence' : 'Resume dry-run review' }}
                </button>
                <button
                  class="button--danger"
                  :disabled="busy || ['cancelled', 'completed'].includes(activeCampaign.status)"
                  @click="campaignAction('cancel')"
                >
                  Cancel campaign
                </button>
                <button v-if="!liveEnabled" disabled>Live sending disabled</button>
              </div>
              <ul class="sms-cards">
                <li v-for="recipient in activeRecipients" :key="recipient.contactId">
                  <strong>{{ recipient.name }} · {{ recipient.phone }}</strong
                  ><small
                    >{{ recipient.status }} · batch {{ recipient.batch }} ·
                    {{ recipient.segments }} segments</small
                  >
                  <pre class="sms-message">{{ recipient.message }}</pre>
                </li>
              </ul>
              <button v-if="recipientCursor" :disabled="busy" @click="operation(moreRecipients)">
                Load more recipients
              </button>
            </section>
          </section>

          <section v-if="tab === 'inbox'" class="panel">
            <h2>Shared inbox</h2>
            <p>
              Latest 100 inbound events. STOP is suppressed automatically; other keyword replies are
              drafts requiring human review. No replies are sent in this release.
            </p>
            <ul class="sms-cards">
              <li v-for="entry in inbox" :key="entry.id">
                <strong
                  >{{ entry.phone || entry.sender }} · {{ entry.keyword || 'Conversation' }}</strong
                ><small>{{ date(entry.receivedAt) }} · {{ entry.status }}</small>
                <pre class="sms-message">{{ entry.message }}</pre>
                <button @click="openInbox(entry)">Review reply draft</button>
              </li>
            </ul>
            <p v-if="!inbox.length">
              No inbound SMS recorded. Configure signed gateway webhooks to populate the inbox.
            </p>
            <section v-if="activeInbox" class="panel">
              <h3>Review {{ activeInbox.phone || activeInbox.sender }}</h3>
              <p v-if="!activeInbox.phone" class="notice notice--info">
                This shortcode or non-phone sender is visible for review but is not an eligible SMS
                reply destination.
              </p>
              <label>Reply draft<textarea v-model="replyDraft" maxlength="1500" rows="5" /></label>
              <label class="sms-check"
                ><input v-model="replyReviewed" type="checkbox" />I reviewed this draft; saving does
                not send it.</label
              >
              <div class="actions">
                <button :disabled="busy || !replyReviewed" @click="saveReply">
                  Save reviewed draft</button
                ><button @click="activeInbox = undefined">Close</button>
              </div>
            </section>
          </section>
        </div>
      </template>
    </div>
  </main>
</template>

<style scoped>
@import '@/assets/festivall-admin.css';
.sms-desk {
  font-size: 16px;
}
.sms-safety {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  background: var(--admin-panel);
  padding: 0.75rem;
  border: 1px solid var(--admin-warning);
}
.sms-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 1rem 0;
}
.sms-tabs button {
  text-transform: capitalize;
}
.sms-tabs [aria-current='page'] {
  border-color: var(--admin-accent);
  background: #253343;
}
.sms-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  gap: 1rem;
  margin: 1rem 0;
}
.sms-desk select {
  width: 100%;
  min-height: 44px;
  padding: 0.65rem;
  color: var(--admin-text);
  background: var(--admin-bg);
  border: 1px solid var(--admin-border);
  font: inherit;
  border-radius: 4px;
}
.sms-desk button {
  min-height: 44px;
}
.sms-desk input[type='checkbox'] {
  width: 24px;
  height: 24px;
}
.sms-check {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 0.75rem;
  min-height: 44px;
  cursor: pointer;
}
.sms-cards {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}
.sms-cards li {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.85rem;
  border: 1px solid var(--admin-border);
  border-radius: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.sms-desk pre {
  max-width: 100%;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
}
.sms-message {
  width: 100%;
  margin: 0.5rem 0;
  padding: 0.85rem;
  background: var(--admin-bg);
  border-radius: 8px;
}
.sms-desk fieldset {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  border: 1px solid var(--admin-border);
  margin: 1rem 0;
}
.sms-desk details {
  margin: 1rem 0;
}
.sms-desk summary {
  cursor: pointer;
  min-height: 44px;
  padding: 0.5rem 0;
}
.sms-desk label {
  margin: 0.65rem 0;
}
@media (max-width: 500px) {
  .sms-safety button {
    width: 100%;
  }
  .sms-tabs button {
    flex: 1 1 30%;
  }
  .sms-desk .actions button {
    flex: 1 1 45%;
  }
}
</style>
