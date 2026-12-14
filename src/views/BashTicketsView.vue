<template>
  <main class="tickets">
    <div class="frame" aria-hidden="true"></div>
    <section class="mat">
      <p class="kicker">{{ THE_BASH.date }} · Cosmo Senior Center</p>
      <h1>tickets</h1>

      <ol class="ladder" aria-label="Price ladder">
        <li v-for="step in ladder" :key="step.id" :class="{ current: step.id === currentStep.id, past: step.past }">
          <span class="label">{{ step.label }}</span>
          <span class="price">${{ step.price }}</span>
          <span class="note">{{ step.note }}</span>
        </li>
      </ol>

      <form class="buy" @submit.prevent="buy">
        <label>
          <span>FESTIVALL ID_CODE <em>(optional)</em></span>
          <input v-model.trim="idCode" maxlength="5" autocomplete="off" placeholder="5 characters" aria-label="FESTIVALL ID_CODE" />
        </label>
        <label>
          <span>How did you hear about The Bash? <em>(optional)</em></span>
          <input v-model.trim="heardFrom" maxlength="80" autocomplete="off" placeholder="Instagram, a DJ, a friend…" />
        </label>
        <label>
          <span>Drinks <em>($5 each, optional)</em></span>
          <select v-model.number="drinks" aria-label="Number of drinks">
            <option v-for="n in drinkOptions" :key="n" :value="n">{{ n === 0 ? 'No drinks' : `${n} drink${n > 1 ? 's' : ''}` }}</option>
          </select>
        </label>
        <button type="submit" :disabled="busy">{{ busy ? 'Opening checkout…' : buttonLabel }}</button>
        <p class="fine">Plus card processing fee, shown at checkout. One ticket per checkout, with up to {{ THE_BASH.pricing.maxDrinksPerOrder }} drinks. ID code discounts apply to the ticket only.</p>
        <p v-if="cancelled && !error" class="notice">Checkout cancelled. Nothing was charged.</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </form>
    </section>
  </main>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { THE_BASH } from '@/config/theBashConfig'

// Deployed separately in thebashfestivall (see bash-functions/).
const CHECKOUT_URL = 'https://us-central1-thebashfestivall.cloudfunctions.net/bashCheckout'

const route = useRoute()
const idCode = ref('')
const heardFrom = ref('')
const drinks = ref(0)
const busy = ref(false)
const error = ref('')
const cancelled = ref(false)
const now = ref(Date.now())

const drinkOptions = Array.from({ length: THE_BASH.pricing.maxDrinksPerOrder + 1 }, (_, n) => n)

const ladder = computed(() => {
  const steps = THE_BASH.priceLadder
  let foundOpen = false
  return steps.map((step) => {
    const ended = step.endsAt ? Date.parse(step.endsAt) <= now.value : false
    const open = !ended && !foundOpen
    if (open) foundOpen = true
    return {
      ...step,
      past: ended,
      note: step.endsAt && !ended ? `Until ${new Date(Date.parse(step.endsAt) - 1).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: 'America/Regina' })} or 100 tickets` : step.endsAt ? 'Ended' : 'Last tier',
      open,
    }
  })
})

const currentStep = computed(() => ladder.value.find((step) => step.open) || ladder.value[ladder.value.length - 1])

const listTotal = computed(() => currentStep.value.price + drinks.value * THE_BASH.pricing.drinkPrice)

const buttonLabel = computed(() => {
  const label = drinks.value > 0 ? `Buy ticket + ${drinks.value} drink${drinks.value > 1 ? 's' : ''}` : 'Buy ticket'
  return `${label} · $${listTotal.value}`
})

async function buy() {
  error.value = ''
  busy.value = true
  try {
    const res = await fetch(CHECKOUT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id_code: idCode.value || undefined, heard_from: heardFrom.value || undefined, drinks: drinks.value }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) {
      error.value = data.error || 'Something went wrong. Please try again.'
      busy.value = false
      return
    }
    window.location.href = data.url
  } catch {
    error.value = 'Could not reach checkout. Check your connection and try again.'
    busy.value = false
  }
}

onMounted(() => {
  cancelled.value = route.query.cancelled === '1'
  if (route.query.code) idCode.value = String(route.query.code).slice(0, 5)
})
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

@font-face {
  font-family: 'Zen Tokyo Zoo';
  src: url('/fonts/Zen-Tokyo-Zoo-Regular.ttf') format('truetype');
  font-display: swap;
}

.tickets {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  position: relative;
  padding: clamp(4.5rem, 12vw, 8rem) clamp(2.5rem, 9vw, 7rem);
}

.frame {
  position: absolute;
  inset: 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.35);
  pointer-events: none;
}

.mat {
  max-width: 34rem;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 2rem;
}

.kicker {
  font-size: 0.8rem;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  opacity: 0.7;
}

h1 {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: clamp(3rem, 10vw, 5rem);
  font-weight: 400;
  line-height: 1;
  margin: 0;
}

.ladder {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 0.75rem;
}

.ladder li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 0.25rem 1rem;
  padding: 1rem 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.25);
  opacity: 0.6;
}

.ladder li.current {
  opacity: 1;
  border-color: #fff;
}

.ladder li.past {
  text-decoration: line-through;
}

.label {
  text-transform: uppercase;
  letter-spacing: 0.15em;
  font-size: 0.85rem;
}

.price {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: 1.75rem;
  grid-row: span 2;
  align-self: center;
}

.note {
  font-size: 0.8rem;
  opacity: 0.7;
}

.buy {
  display: grid;
  gap: 1rem;
}

label {
  display: grid;
  gap: 0.5rem;
  font-size: 0.85rem;
}

label em {
  opacity: 0.6;
  font-style: normal;
}

input,
select {
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.5);
  color: #fff;
  padding: 0.75rem;
  font: inherit;
}

input {
  text-transform: uppercase;
  letter-spacing: 0.2em;
}

select option {
  color: #000;
}

button {
  background: #fff;
  color: #000;
  border: none;
  padding: 1rem;
  font: inherit;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: progress;
}

.fine {
  font-size: 0.75rem;
  opacity: 0.6;
  margin: 0;
}

.notice {
  font-size: 0.85rem;
  margin: 0;
}

.error {
  color: #ff8a8a;
  font-size: 0.85rem;
  margin: 0;
}
</style>
