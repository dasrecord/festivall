<template>
  <main class="offer-page">
    <section class="mat">
      <p class="kicker">The Bash 2027 · investor offer</p>

      <form v-if="!offer" class="stack" @submit.prevent="open">
        <p class="lede">Enter the email this offer was sent to, to view it.</p>
        <label class="field">
          <span>Email</span>
          <input v-model="email" type="email" required autocomplete="email" />
        </label>
        <button type="submit" :disabled="busy">View offer</button>
      </form>

      <template v-else>
        <h1>{{ offer.name }}</h1>
        <p class="lede">
          Your stake is ${{ money(offer.amountCad) }} if split two ways. Your stake is returned first. Investors together then share
          {{ offer.profitSharePct }}% of gross profit, and each person's slice depends on how many investors there are.
        </p>
        <p class="lede">
          Pay your stake in cash, or cover part of it in kind with gear or services worth about the same in CAD. Anything not covered
          in kind is paid in cash.
        </p>

        <table v-for="split in splitsView" :key="split.ways" class="split">
          <caption>{{ split.ways }} investors · stake ${{ money(split.stakeCad) }}</caption>
          <thead>
            <tr><th>Ticket sales</th><th>Your payout</th><th>Profit on your stake</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in split.rows" :key="row.salesPct">
              <td>{{ row.salesPct }}% sold</td>
              <td>${{ money(row.payoutCad) }}</td>
              <td :class="row.profitCad < 0 ? 'neg' : 'pos'">{{ row.profitCad >= 0 ? '+' : '' }}${{ money(row.profitCad) }}</td>
            </tr>
          </tbody>
        </table>

        <p class="lede small">
          Projections only. Your stake is returned in every case. A profit share is paid only if gross profit is above zero.
          Estimates use the ticket price ladder and {{ offer.capacity }} tickets.
        </p>

        <section v-if="offer.breakdown" class="breakdown">
          <h2>Budget breakdown</h2>
          <table>
            <tbody>
              <tr><td>Ticket sales to date</td><td>${{ money(offer.breakdown.revenue.ticketsCad) }}</td></tr>
              <tr><td>Other revenue</td><td>${{ money(offer.breakdown.revenue.otherCad) }}</td></tr>
              <tr><td>DJs (committed)</td><td>${{ money(offer.breakdown.djsCad) }}</td></tr>
              <tr><td>Crew (committed)</td><td>${{ money(offer.breakdown.crewCad) }}</td></tr>
              <tr v-for="expense in offer.breakdown.expenses" :key="expense.category">
                <td class="capitalize">{{ expense.category }}</td>
                <td>${{ money(expense.committedCad) }}</td>
              </tr>
              <tr class="total"><td>Total committed costs</td><td>${{ money(offer.breakdown.committedCad) }}</td></tr>
            </tbody>
          </table>
        </section>

        <BashAgreement
          title="Profit-participation agreement"
          :version="offer.agreementVersion"
          :sections="investorAgreement(offer)"
        />

        <div v-if="offer.status === 'pending'" class="actions-block">
          <section class="inkind">
            <h2>Pay part in kind (optional)</h2>
            <p class="lede small">
              Add gear or services you are contributing and their approximate CAD value. The in-kind total can't be more than your stake.
            </p>
            <div v-for="(row, i) in inKindRows" :key="i" class="item">
              <label class="field">
                <span>Item</span>
                <select v-model="row.type">
                  <option v-for="t in IN_KIND_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
                </select>
              </label>
              <label class="field">
                <span>Value, CAD</span>
                <input v-model="row.valueCad" type="number" min="1" step="1" inputmode="decimal" />
              </label>
              <label class="field">
                <span>{{ row.type === 'other' ? 'Describe it' : 'Note (optional)' }}</span>
                <input v-model="row.description" maxlength="120" />
              </label>
              <button type="button" class="ghost" @click="removeItem(i)">Remove</button>
            </div>
            <button type="button" class="ghost" :disabled="inKindRows.length >= MAX_ITEMS" @click="addItem">Add in-kind item</button>
            <p class="lede small">In-kind total: ${{ money(inKindTotal) }}</p>

            <table class="split">
              <caption>Cash you would pay</caption>
              <thead>
                <tr><th>Investors</th><th>Stake</th><th>In kind</th><th>Cash</th></tr>
              </thead>
              <tbody>
                <tr v-for="split in splitsView" :key="split.ways">
                  <td>{{ split.ways }}</td>
                  <td>${{ money(split.stakeCad) }}</td>
                  <td>${{ money(inKindOn(split.stakeCad)) }}</td>
                  <td>${{ money(cashDue(split.stakeCad)) }}</td>
                </tr>
              </tbody>
            </table>

            <p v-if="inKindError" class="error" role="alert">{{ inKindError }}</p>
            <label class="check">
              <input v-model="cashConfirmed" type="checkbox" />
              <span>I confirm I will pay the rest of my stake in cash.</span>
            </label>
          </section>

          <label class="check">
            <input v-model="agreementRead" type="checkbox" />
            <span>I have read the agreement above and agree to its terms.</span>
          </label>

          <h2>Would you be interested?</h2>
          <div class="actions">
            <button type="button" :disabled="!canAccept" @click="respond('accepted')">Yes, I'm in</button>
            <button type="button" class="ghost" :disabled="busy" @click="respond('declined')">No, thanks</button>
          </div>
        </div>
        <template v-else>
          <p class="lede">
            You {{ offer.status === 'accepted' ? 'accepted' : 'declined' }} this offer. Contact the Bash team to change it.
          </p>
          <ul v-if="offer.status === 'accepted' && offer.inKindItems?.length" class="inkind-list">
            <li v-for="(item, i) in offer.inKindItems" :key="i">
              {{ IN_KIND_LABELS[item.type] }}<span v-if="item.description"> · {{ item.description }}</span>: ${{ money(item.valueCad) }} in kind
            </li>
          </ul>
        </template>
      </template>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </section>
  </main>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { investorAgreement } from '@/config/bashAgreements'
import BashAgreement from '@/components/BashAgreement.vue'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'

const route = useRoute()
const email = ref('')
const offer = ref(null)
const busy = ref(false)
const error = ref('')

const money = (value) => Number(value || 0).toFixed(2)

const MAX_ITEMS = 10
const IN_KIND_TYPES = [
  { value: 'speaker_rig', label: 'Speaker rig' },
  { value: 'lights', label: 'Lights' },
  { value: 'other', label: 'Other' },
]
const IN_KIND_LABELS = Object.fromEntries(IN_KIND_TYPES.map((t) => [t.value, t.label]))
const inKindRows = ref([])
const cashConfirmed = ref(false)
const agreementRead = ref(false)

const addItem = () => inKindRows.value.push({ type: 'speaker_rig', description: '', valueCad: '' })
const removeItem = (index) => inKindRows.value.splice(index, 1)

const inKindTotal = computed(() => inKindRows.value.reduce((sum, row) => sum + (Number(row.valueCad) || 0), 0))
const inKindOn = (stakeCad) => Math.min(inKindTotal.value, stakeCad)
const cashDue = (stakeCad) => Math.max(0, stakeCad - inKindTotal.value)

// Mirrors the server's checks so the Accept button only enables when the server would accept.
const inKindError = computed(() => {
  if (!offer.value) return ''
  for (const row of inKindRows.value) {
    if (!(Number(row.valueCad) > 0)) return 'Enter a CAD value above zero for each item.'
    if (row.type === 'other' && !row.description.trim()) return 'Describe each "Other" item.'
  }
  if (inKindTotal.value > offer.value.amountCad) return 'In-kind cannot be more than your stake.'
  return ''
})
const canAccept = computed(() => cashConfirmed.value && agreementRead.value && !inKindError.value && !busy.value)

// Pivots the scenarios into one table per split count, so the investor compares options side by side.
const splitsView = computed(() => {
  if (!offer.value) return []
  const counts = offer.value.scenarios[0].splits.map((split) => split.ways)
  return counts.map((ways) => {
    const first = offer.value.scenarios[0].splits.find((split) => split.ways === ways)
    return {
      ways,
      stakeCad: first.stakeCad,
      rows: offer.value.scenarios.map((scenario) => {
        const split = scenario.splits.find((s) => s.ways === ways)
        return { salesPct: scenario.salesPct, payoutCad: split.payoutCad, profitCad: split.profitCad }
      }),
    }
  })
})

async function post(path, body) {
  const res = await fetch(`${FUNCTIONS}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

async function open() {
  error.value = ''
  busy.value = true
  try {
    offer.value = await post('bashInvestorView', { token: route.params.token, email: email.value })
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function respond(response) {
  error.value = ''
  busy.value = true
  try {
    const body = { token: route.params.token, email: email.value, response }
    if (response === 'accepted') {
      body.inKindItems = inKindRows.value.map((row) => ({
        type: row.type,
        description: row.description.trim(),
        valueCad: Number(row.valueCad),
      }))
      body.cashRemainderConfirmed = cashConfirmed.value
      body.agreementAccepted = agreementRead.value
    }
    await post('bashInvestorRespond', body)
    offer.value = await post('bashInvestorView', { token: route.params.token, email: email.value })
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

.offer-page {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  padding: clamp(3rem, 8vw, 5rem) clamp(1.5rem, 6vw, 4rem);
}

.mat {
  max-width: 44rem;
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

h1 {
  font-weight: 400;
  font-size: 2rem;
  margin: 0;
}

h2 {
  font-weight: 400;
  font-size: 1.4rem;
  margin: 0.5rem 0 0;
  width: 100%;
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

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
}

.actions-block {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.inkind {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.item {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
  align-items: end;
}

.item button {
  grid-column: 1 / -1;
  justify-self: start;
}

.check {
  display: flex;
  gap: 0.6rem;
  align-items: flex-start;
  font-size: 0.95rem;
}

.check input {
  width: auto;
  margin-top: 0.3rem;
}

select {
  background: transparent;
  color: #fff;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
  padding: 0.5rem 0;
  font: inherit;
  font-size: 1rem;
}

option {
  color: #000;
}

.inkind-list {
  padding-left: 1.2rem;
  line-height: 1.8;
}

.split {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95rem;
}

.split caption {
  text-align: left;
  padding-bottom: 0.5rem;
  letter-spacing: 0.05em;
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

.small {
  font-size: 0.85rem;
  opacity: 0.8;
}

.pos {
  color: #9be59b;
}

.neg {
  color: #ff8a8a;
}

.error {
  color: #ff8a8a;
  margin: 0;
}

.breakdown {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.breakdown table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95rem;
}

.breakdown td {
  padding: 0.4rem 0.75rem 0.4rem 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.2);
}

.breakdown td:last-child {
  text-align: right;
}

.breakdown .total td {
  font-weight: 600;
}

.capitalize {
  text-transform: capitalize;
}
</style>
