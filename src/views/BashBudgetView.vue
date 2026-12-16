<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash · budget</p>
      <p class="lede"><router-link to="/admin/bash/investors">Investor offers →</router-link></p>

      <template v-if="budget">
        <div class="summary">
          <div><span>Revenue</span><strong>${{ money(budget.totals.revenueCad) }}</strong></div>
          <div><span>Committed</span><strong>${{ money(budget.totals.committedCad) }}</strong></div>
          <div><span>Paid out</span><strong>${{ money(budget.totals.paidCad) }}</strong></div>
          <div><span>Outstanding</span><strong>${{ money(budget.totals.outstandingCad) }}</strong></div>
          <div><span>Net</span><strong :class="budget.totals.netCad < 0 ? 'neg' : 'pos'">${{ money(budget.totals.netCad) }}</strong></div>
        </div>

        <h2>Revenue</h2>
        <p class="lede">
          {{ budget.revenue.ticketCount }} tickets sold through the site: ${{ money(budget.revenue.ticketsCad) }}
          (before card fees). Door sales are not tracked online, so add them below.
        </p>
        <table v-if="budget.revenue.items.length">
          <tbody>
            <tr v-for="item in budget.revenue.items" :key="item.id">
              <td>{{ item.label }}</td>
              <td>${{ money(item.amount) }}</td>
              <td><button type="button" class="ghost small" :disabled="busy" @click="removeItem(item)">Remove</button></td>
            </tr>
          </tbody>
        </table>
        <form class="row" @submit.prevent="addRevenue">
          <input v-model="revenueForm.label" type="text" maxlength="80" placeholder="Door sales, sponsorship…" required />
          <input v-model="revenueForm.amount" type="number" min="0.01" step="0.01" placeholder="CAD" required />
          <button type="submit" :disabled="busy">Add revenue</button>
        </form>

        <h2>DJs</h2>
        <p class="lede">Base fee plus $3 per ticket sold with the DJ's code. Base is committed once a DJ is signed.</p>
        <table v-if="budget.djs.lines.length">
          <thead>
            <tr><th>Name</th><th>Code</th><th>Tickets</th><th>Base</th><th>Commission</th><th>Total</th><th>Paid</th></tr>
          </thead>
          <tbody>
            <tr v-for="line in budget.djs.lines" :key="line.code">
              <td>{{ line.name }}</td>
              <td>{{ line.code }}</td>
              <td>{{ line.tickets }}</td>
              <td>${{ money(line.baseCad) }}</td>
              <td>${{ money(line.commissionCad) }}</td>
              <td>${{ money(line.totalCad) }}</td>
              <td>
                <button type="button" class="ghost small" :disabled="busy" @click="setPayoutPaid(line, !line.paidOut)">
                  {{ line.paidOut ? 'Paid' : 'Mark paid' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="lede">No signed DJs yet.</p>

        <h2>Crew</h2>
        <table v-if="budget.crew.lines.length">
          <thead>
            <tr><th>Name</th><th>Role</th><th>Total</th><th>Paid</th></tr>
          </thead>
          <tbody>
            <tr v-for="line in budget.crew.lines" :key="line.code">
              <td>{{ line.name }}</td>
              <td>{{ line.crewRole || 'Crew' }}</td>
              <td>${{ money(line.totalCad) }}</td>
              <td>
                <button type="button" class="ghost small" :disabled="busy" @click="setPayoutPaid(line, !line.paidOut)">
                  {{ line.paidOut ? 'Paid' : 'Mark paid' }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="lede">No signed crew yet. Invite crew from the artists page.</p>

        <template v-for="category in categories" :key="category.key">
          <h2>{{ category.title }}</h2>
          <table v-if="budget.categories[category.key].items.length">
            <tbody>
              <tr v-for="item in budget.categories[category.key].items" :key="item.id">
                <td>{{ item.label }}</td>
                <td>${{ money(item.amount) }}</td>
                <td>
                  <button type="button" class="ghost small" :disabled="busy" @click="setItemPaid(item, !item.paid)">
                    {{ item.paid ? 'Paid' : 'Mark paid' }}
                  </button>
                </td>
                <td><button type="button" class="ghost small" :disabled="busy" @click="removeItem(item)">Remove</button></td>
              </tr>
            </tbody>
          </table>
          <p class="lede">
            Committed ${{ money(budget.categories[category.key].committedCad) }} ·
            Paid ${{ money(budget.categories[category.key].paidCad) }}
          </p>
          <form class="row" @submit.prevent="addExpense(category.key)">
            <input v-model="expenseForms[category.key].label" type="text" maxlength="80" placeholder="Description" required />
            <input v-model="expenseForms[category.key].amount" type="number" min="0.01" step="0.01" placeholder="CAD" required />
            <button type="submit" :disabled="busy">Add</button>
          </form>
        </template>
      </template>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button type="button" class="ghost" :disabled="busy" @click="load">Refresh</button>
    </section>
  </main>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { onAuthStateChanged } from 'firebase/auth'
import { festivall_auth } from '@/firebase'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'

const categories = [
  { key: 'infrastructure', title: 'Infrastructure' },
  { key: 'marketing', title: 'Marketing' },
  { key: 'food', title: 'Food and drink' },
  { key: 'miscellaneous', title: 'Miscellaneous' },
]

const budget = ref(null)
const busy = ref(false)
const error = ref('')
const revenueForm = reactive({ label: '', amount: '' })
const expenseForms = reactive(
  Object.fromEntries(categories.map((c) => [c.key, { label: '', amount: '' }])),
)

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
  if (!user) throw new Error('Please sign in to manage the Bash budget.')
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

async function update(body) {
  error.value = ''
  busy.value = true
  try {
    await call('bashBudgetUpdate', { method: 'POST', body })
    await load()
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

function addRevenue() {
  const { label, amount } = revenueForm
  return update({ action: 'addItem', kind: 'revenue', label, amount: Number(amount) }).then(() => {
    if (!error.value) Object.assign(revenueForm, { label: '', amount: '' })
  })
}

function addExpense(category) {
  const form = expenseForms[category]
  return update({ action: 'addItem', kind: 'expense', category, label: form.label, amount: Number(form.amount) }).then(() => {
    if (!error.value) Object.assign(form, { label: '', amount: '' })
  })
}

const removeItem = (item) => update({ action: 'removeItem', id: item.id })
const setItemPaid = (item, paid) => update({ action: 'setItemPaid', id: item.id, paid })
const setPayoutPaid = (line, paid) => update({ action: 'setPayoutPaid', code: line.code, paid })

async function load() {
  error.value = ''
  try {
    budget.value = await call('bashBudget')
  } catch (e) {
    error.value = e.message
  }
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
  max-width: 56rem;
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
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: 1rem;
}

.summary div {
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 0.8rem 1rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.summary span {
  font-size: 0.75rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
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

.row {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: flex-end;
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

input:first-child {
  flex: 1 1 14rem;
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

.lede {
  margin: 0;
  line-height: 1.5;
}

.error {
  color: #ff8a8a;
  margin: 0;
}
</style>
