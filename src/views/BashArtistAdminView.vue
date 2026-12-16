<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash · artists</p>
      <p class="lede"><router-link to="/admin/bash/budget">Open the budget →</router-link></p>

        <form class="stack" @submit.prevent="invite">
          <h2>Invite a DJ or crew member</h2>
          <label class="field">
            <span>Role</span>
            <select v-model="form.role">
              <option value="dj">DJ / artist</option>
              <option value="crew">Crew</option>
            </select>
          </label>
          <template v-if="form.role === 'crew'">
            <label class="field">
              <span>Crew role (for example, Lighting and Resolume, or Front gate)</span>
              <input v-model="form.crewRole" type="text" maxlength="60" required />
            </label>
            <label class="field">
              <span>Base fee, CAD (paid once marked done)</span>
              <input v-model="form.basePayoutCad" type="number" min="0" max="1000" step="1" required />
            </label>
          </template>
          <label class="field">
            <span>Name</span>
            <input v-model="form.name" type="text" required />
          </label>
          <label class="field">
            <span>Act name (optional)</span>
            <input v-model="form.actName" type="text" />
          </label>
          <label class="field">
            <span>Email</span>
            <input v-model="form.email" type="email" required />
          </label>
          <label class="field field-check">
            <input v-model="form.sendOffer" type="checkbox" />
            <span>Email the offer to them now</span>
          </label>
          <button type="submit" :disabled="busy">Create invite</button>
          <p v-if="inviteUrl" class="ok">Offer link: <a :href="inviteUrl">{{ inviteUrl }}</a>
            <span v-if="inviteEmailed"> · emailed</span>
            <span v-else-if="inviteRequestedEmail"> · email not sent, copy the link</span>
          </p>
        </form>

        <h2>Payouts</h2>
        <p v-if="report" class="lede">
          {{ report.totalTickets }} tickets · ${{ report.totalRevenueCad }} base revenue
        </p>
        <table v-if="report && report.artists.length">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Code</th>
              <th>Tickets</th>
              <th>Commission</th>
              <th>Base</th>
              <th>Done</th>
              <th>Total payout</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in report.artists" :key="row.code">
              <td>{{ row.name }}</td>
              <td>{{ row.role === 'crew' ? row.crewRole || 'Crew' : 'DJ' }}</td>
              <td>{{ row.code }}</td>
              <td>{{ row.tickets }}</td>
              <td>${{ row.commissionCad.toFixed(2) }}</td>
              <td>${{ row.basePayoutCad.toFixed(2) }}</td>
              <td>
                <button type="button" class="ghost small" :disabled="busy" @click="setPerformed(row, !row.performed)">
                  {{ row.performed ? 'Yes' : 'No' }}
                </button>
              </td>
              <td>${{ row.payoutCad.toFixed(2) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else-if="report" class="lede">No signed DJs or crew yet.</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="button" class="ghost" @click="loadPayouts">Refresh payouts</button>
    </section>
  </main>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { onAuthStateChanged } from 'firebase/auth'
import { festivall_auth } from '@/firebase'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'

const form = reactive({ role: 'dj', crewRole: '', basePayoutCad: '', name: '', actName: '', email: '', sendOffer: true })
const inviteUrl = ref('')
const inviteEmailed = ref(false)
const inviteRequestedEmail = ref(false)
const report = ref(null)
const busy = ref(false)
const error = ref('')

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
  if (!user) throw new Error('Please sign in to manage The Bash artists.')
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

async function invite() {
  error.value = ''
  busy.value = true
  try {
    const body = { name: form.name, actName: form.actName, email: form.email, role: form.role, sendOffer: form.sendOffer }
    if (form.role === 'crew') {
      body.crewRole = form.crewRole
      body.basePayoutCad = Number(form.basePayoutCad)
    }
    const data = await call('bashArtistInvite', { method: 'POST', body })
    inviteUrl.value = data.offerUrl
    inviteEmailed.value = data.emailSent === true
    inviteRequestedEmail.value = form.sendOffer
    Object.assign(form, { role: 'dj', crewRole: '', basePayoutCad: '', name: '', actName: '', email: '', sendOffer: true })
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function setPerformed(row, performed) {
  error.value = ''
  busy.value = true
  try {
    await call('bashArtistPerform', { method: 'POST', body: { code: row.code, performed } })
    await loadPayouts()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function loadPayouts() {
  error.value = ''
  try {
    report.value = await call('bashArtistPayouts')
  } catch (e) {
    error.value = e.message
  }
}

onMounted(loadPayouts)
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
  max-width: 52rem;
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

.stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  font-size: 0.85rem;
  letter-spacing: 0.05em;
}

input,
select {
  background: transparent;
  color: #fff;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
  padding: 0.5rem 0;
  font: inherit;
  font-size: 1rem;
}

select option {
  color: #000;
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

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95rem;
}

th,
td {
  text-align: left;
  padding: 0.5rem 0.75rem 0.5rem 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
}

.lede,
.ok {
  margin: 0;
  line-height: 1.5;
}

.ok a,
.lede {
  color: #fff;
  word-break: break-all;
}

.error {
  color: #ff8a8a;
  margin: 0;
}
</style>
