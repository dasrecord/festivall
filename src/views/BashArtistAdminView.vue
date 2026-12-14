<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash · artists</p>

      <form v-if="!token" class="stack" @submit.prevent="saveToken">
        <label class="field">
          <span>Admin token</span>
          <input v-model="tokenInput" type="password" autocomplete="off" required />
        </label>
        <button type="submit">Continue</button>
      </form>

      <template v-else>
        <form class="stack" @submit.prevent="invite">
          <h2>Invite an artist</h2>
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
          <button type="submit" :disabled="busy">Create invite</button>
          <p v-if="inviteUrl" class="ok">Offer link: <a :href="inviteUrl">{{ inviteUrl }}</a></p>
        </form>

        <h2>Payouts</h2>
        <p v-if="report" class="lede">
          {{ report.totalTickets }} tickets · ${{ report.totalRevenueCad }} base revenue · pool ${{ report.poolCad }}
        </p>
        <table v-if="report && report.artists.length">
          <thead>
            <tr>
              <th>Artist</th>
              <th>Code</th>
              <th>Tickets</th>
              <th>Pool share</th>
              <th>Total payout</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in report.artists" :key="row.code">
              <td>{{ row.name }}</td>
              <td>{{ row.code }}</td>
              <td>{{ row.tickets }}</td>
              <td>${{ row.poolShareCad.toFixed(2) }}</td>
              <td>${{ row.payoutCad.toFixed(2) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-else-if="report" class="lede">No signed artists yet.</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="button" class="ghost" @click="loadPayouts">Refresh payouts</button>
      </template>
    </section>
  </main>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'
const STORAGE_KEY = 'bashAdminToken'

const tokenInput = ref('')
const token = ref(sessionStorage.getItem(STORAGE_KEY) || '')
const form = reactive({ name: '', actName: '', email: '' })
const inviteUrl = ref('')
const report = ref(null)
const busy = ref(false)
const error = ref('')

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${FUNCTIONS}/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-admin-token': token.value },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

function saveToken() {
  token.value = tokenInput.value.trim()
  sessionStorage.setItem(STORAGE_KEY, token.value)
  loadPayouts()
}

async function invite() {
  error.value = ''
  busy.value = true
  try {
    const data = await call('bashArtistInvite', { method: 'POST', body: { ...form } })
    inviteUrl.value = data.offerUrl
    Object.assign(form, { name: '', actName: '', email: '' })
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
    if (e.message.includes('401') || /not authorized/i.test(e.message)) {
      sessionStorage.removeItem(STORAGE_KEY)
      token.value = ''
    }
  }
}

onMounted(() => {
  if (token.value) loadPayouts()
})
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
