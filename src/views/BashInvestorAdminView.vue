<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash · investors</p>
      <BashNav />

      <template v-if="report">
        <h2>Deal from the budget</h2>
        <div class="summary">
          <div><span>Committed costs</span><strong>${{ money(report.deal.committedCad) }}</strong></div>
          <div v-for="level in report.deal.levels" :key="level.salesPct">
            <span>Gross profit at {{ level.salesPct }}%</span>
            <strong :class="level.grossProfitCad < 0 ? 'neg' : 'pos'">${{ money(level.grossProfitCad) }}</strong>
          </div>
        </div>
        <p class="lede">
          Investors share {{ report.deal.profitSharePct }}% of gross profit. Gross profit is ticket sales at each level plus
          other revenue, minus committed costs. Ticket sales are projected from the price ladder and {{ report.deal.capacity }} tickets.
        </p>

        <h2>New offer</h2>
        <form class="stack" @submit.prevent="create">
          <div class="row">
            <label class="field"><span>Name</span><input v-model="form.name" type="text" maxlength="80" required /></label>
            <label class="field"><span>Email (blank to send the link yourself)</span><input v-model="form.email" type="email" /></label>
          </div>
          <div class="row">
            <label class="field"><span>2-way stake, CAD</span><input v-model="form.amountCad" type="number" min="1" step="1" required /></label>
            <label class="field"><span>In-kind agreed value, CAD (admin only, optional)</span><input v-model="form.inKindCad" type="number" min="0" step="1" /></label>
            <label class="field"><span>In-kind note</span><input v-model="form.inKindNote" type="text" maxlength="120" placeholder="Speaker rig rental" /></label>
          </div>
          <label class="field field-check"><input v-model="form.sendOffer" type="checkbox" /><span>Email the offer now</span></label>
          <label class="field field-check"><input v-model="form.showBreakdown" type="checkbox" /><span>Show budget breakdown to this investor</span></label>
          <button type="submit" :disabled="busy">Create offer</button>
        </form>
        <p v-if="created" class="ok">
          Link: <a :href="created.offerUrl">{{ created.offerUrl }}</a>
          <span v-if="created.emailSent"> · emailed</span>
          <span v-else-if="form.sendOffer"> · email not sent, copy the link</span>
        </p>

        <h2>Offers</h2>
        <p v-if="!report.offers.length" class="lede">No offers yet.</p>
        <article v-for="offer in report.offers" :key="offer.token" class="offer">
          <header>
            <strong>{{ offer.name }}</strong>
            <span class="muted">{{ offer.email || 'No email, link only' }}</span>
            <span :class="['status', offer.status]">{{ offer.status }}</span>
          </header>
          <p class="lede">
            Stake ${{ money(offer.amountCad) }} (2-way) · total capital ${{ money(offer.totalCapitalCad) }}
            <span v-if="offer.inKindCad"> · in-kind ${{ money(offer.inKindCad) }} {{ offer.inKindNote ? `(${offer.inKindNote})` : '' }}</span>
            <span v-if="offer.inKindItems?.length"> · investor in-kind: {{ offer.inKindItems.map((item) => `${item.description || item.type} $${money(item.valueCad)}`).join(', ') }}</span>
          </p>
          <table>
            <thead>
              <tr>
                <th>Sales</th>
                <th v-for="split in offer.scenarios[0].splits" :key="split.ways">
                  {{ split.ways }} ways · stake ${{ money(split.stakeCad) }} · cash ${{ money(split.cashDueCad) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="scenario in offer.scenarios" :key="scenario.salesPct">
                <td>{{ scenario.salesPct }}%</td>
                <td v-for="split in scenario.splits" :key="split.ways" :class="split.payoutCad === 0 ? 'muted' : ''">
                  ${{ money(split.payoutCad) }} <span class="muted">({{ split.profitCad >= 0 ? '+' : '' }}{{ money(split.profitCad) }})</span>
                </td>
              </tr>
            </tbody>
          </table>
          <div class="actions">
            <button type="button" class="ghost small" :disabled="busy" @click="setStatus(offer, 'accepted')">Mark accepted</button>
            <button type="button" class="ghost small" :disabled="busy" @click="setStatus(offer, 'declined')">Mark declined</button>
            <button type="button" class="ghost small" :disabled="busy" @click="setStatus(offer, 'pending')">Reset to pending</button>
            <button type="button" class="ghost small" @click="copy(offer.offerUrl)">Copy link</button>
            <button type="button" class="ghost small" :disabled="busy" @click="setBreakdown(offer, !offer.showBreakdown)">
              {{ offer.showBreakdown ? 'Hide budget breakdown' : 'Show budget breakdown' }}
            </button>
            <button type="button" class="ghost small" :disabled="busy" @click="remove(offer)">Remove</button>
          </div>
        </article>
      </template>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="button" class="ghost" :disabled="busy" @click="load">Refresh</button>
    </section>
  </main>
</template>

<script setup>
import BashNav from '@/components/BashNav.vue'
import { onMounted, reactive, ref } from 'vue'
import { onAuthStateChanged } from 'firebase/auth'
import { festivall_auth } from '@/firebase'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'

const report = ref(null)
const busy = ref(false)
const error = ref('')
const created = ref(null)
const form = reactive({ name: '', email: '', amountCad: '', inKindCad: '', inKindNote: '', sendOffer: true, showBreakdown: false })

const money = (value) => Number(value || 0).toFixed(2)

// Firebase Auth restores the session asynchronously, so wait for it before reading currentUser.
function currentUser() {
  return new Promise((resolve) => {
    if (festivall_auth.currentUser) return resolve(festivall_auth.currentUser)
    const stop = onAuthStateChanged(festivall_auth, (user) => {
      stop()
      resolve(user)
    })
  })
}

async function call(path, { method = 'GET', body } = {}) {
  const user = await currentUser()
  if (!user) throw new Error('Please sign in to manage investor offers.')
  const token = await user.getIdToken()
  const res = await fetch(`${FUNCTIONS}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

async function load() {
  error.value = ''
  try {
    report.value = await call('bashInvestors')
  } catch (e) {
    error.value = e.message
  }
}

async function create() {
  error.value = ''
  busy.value = true
  try {
    created.value = await call('bashInvestorUpdate', {
      method: 'POST',
      body: {
        action: 'create',
        name: form.name,
        email: form.email,
        amountCad: Number(form.amountCad),
        inKindCad: form.inKindCad === '' ? 0 : Number(form.inKindCad),
        inKindNote: form.inKindNote,
        sendOffer: form.sendOffer,
        showBreakdown: form.showBreakdown,
      },
    })
    Object.assign(form, { name: '', email: '', amountCad: '', inKindCad: '', inKindNote: '', sendOffer: true, showBreakdown: false })
    await load()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function act(body) {
  error.value = ''
  busy.value = true
  try {
    await call('bashInvestorUpdate', { method: 'POST', body })
    await load()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

const setStatus = (offer, status) => act({ action: 'setStatus', token: offer.token, status })
const setBreakdown = (offer, showBreakdown) => act({ action: 'setBreakdown', token: offer.token, showBreakdown })
const remove = (offer) => act({ action: 'remove', token: offer.token })

function copy(url) {
  navigator.clipboard?.writeText(url)
}

onMounted(load)
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

.admin {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  padding: clamp(3rem, 8vw, 5rem) clamp(1.5rem, 6vw, 4rem);
}

.mat {
  max-width: 60rem;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.kicker {
  font-size: 0.8rem;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  opacity: 0.7;
  margin: 0;
}

h2 {
  font-weight: 400;
  font-size: 1.5rem;
  margin: 1rem 0 0;
}

.summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
  gap: 1rem;
}

.summary div {
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 0.8rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.summary span,
.muted {
  font-size: 0.8rem;
  opacity: 0.7;
}

.summary strong {
  font-size: 1.3rem;
  font-weight: 400;
}

.pos {
  color: #9be59b;
}

.neg {
  color: #ff8a8a;
}

.stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 1.5rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  font-size: 0.85rem;
  letter-spacing: 0.05em;
  flex: 1 1 12rem;
}

.field-check {
  flex-direction: row;
  align-items: center;
  gap: 0.6rem;
}

input {
  background: transparent;
  color: #fff;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
  padding: 0.5rem 0;
  font: inherit;
  font-size: 1rem;
}

button {
  align-self: flex-start;
  background: #fff;
  color: #000;
  border: 0;
  padding: 0.7rem 1.4rem;
  font: inherit;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  cursor: pointer;
}

button.ghost {
  background: transparent;
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.5);
}

button.small {
  padding: 0.3rem 0.7rem;
  font-size: 0.75rem;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

.offer {
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 1rem 1.2rem;
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}

.offer header {
  display: flex;
  flex-wrap: wrap;
  gap: 0.8rem;
  align-items: baseline;
}

.status {
  font-size: 0.75rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  border: 1px solid rgba(255, 255, 255, 0.4);
  padding: 0.1rem 0.5rem;
}

.status.accepted {
  color: #9be59b;
}

.status.declined {
  color: #ff8a8a;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.9rem;
}

th,
td {
  text-align: left;
  padding: 0.4rem 0.6rem 0.4rem 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
}

.lede {
  margin: 0;
  line-height: 1.5;
}

.ok a,
.lede a {
  color: #fff;
  word-break: break-all;
}

.error {
  color: #ff8a8a;
  margin: 0;
}
</style>
