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
          Your stake is ${{ money(offer.amountCad) }} if split two ways. Investors together share {{ offer.profitSharePct }}%
          of gross profit, and each person's slice depends on how many investors there are.
        </p>
        <p v-if="offer.inKindCad" class="lede">
          Your in-kind contribution of ${{ money(offer.inKindCad) }}
          <span v-if="offer.inKindNote">({{ offer.inKindNote }})</span> counts toward your stake, so it reduces the cash you'd put in.
        </p>

        <table v-for="split in splitsView" :key="split.ways" class="split">
          <caption>{{ split.ways }} investors · stake ${{ money(split.stakeCad) }} · cash ${{ money(split.cashDueCad) }}</caption>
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
          Projections only. If gross profit is zero or less, no profit share is paid. Estimates use the ticket price ladder and
          {{ offer.capacity }} tickets.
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

        <div v-if="offer.status === 'pending'" class="actions">
          <h2>Would you be interested?</h2>
          <button type="button" :disabled="busy" @click="respond('accepted')">Yes, I'm in</button>
          <button type="button" class="ghost" :disabled="busy" @click="respond('declined')">No, thanks</button>
        </div>
        <p v-else class="lede">
          You {{ offer.status === 'accepted' ? 'accepted' : 'declined' }} this offer. Contact the Bash team to change it.
        </p>
      </template>

      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </section>
  </main>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'

const route = useRoute()
const email = ref('')
const offer = ref(null)
const busy = ref(false)
const error = ref('')

const money = (value) => Number(value || 0).toFixed(2)

// Pivots the scenarios into one table per split count, so the investor compares options side by side.
const splitsView = computed(() => {
  if (!offer.value) return []
  const counts = offer.value.scenarios[0].splits.map((split) => split.ways)
  return counts.map((ways) => {
    const first = offer.value.scenarios[0].splits.find((split) => split.ways === ways)
    return {
      ways,
      stakeCad: first.stakeCad,
      cashDueCad: first.cashDueCad,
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
    await post('bashInvestorRespond', { token: route.params.token, email: email.value, response })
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
