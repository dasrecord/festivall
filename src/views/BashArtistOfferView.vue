<template>
  <main class="offer">
    <div class="frame" aria-hidden="true"></div>
    <section class="mat">
      <p class="kicker">{{ isCrew ? 'Festivall wants you on crew' : 'Festivall wants to book you' }}</p>
      <h1>{{ signed ? "You're booked." : 'The offer.' }}</h1>

      <form v-if="!offer" class="stack" @submit.prevent="unlock">
        <p>Enter the email this offer was sent to.</p>
        <label class="field">
          <span>Email</span>
          <input v-model="email" type="email" autocomplete="email" required />
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <button type="submit" :disabled="busy">{{ busy ? 'Checking…' : 'Open offer' }}</button>
      </form>

      <template v-else>
        <p class="lede">
          Hi {{ offer.name }}{{ offer.actName ? `, ${offer.actName}` : '' }}. You're on the lineup for
          {{ THE_BASH.name }} {{ THE_BASH.year }}, {{ THE_BASH.date }} at {{ THE_BASH.venue }}.
          <template v-if="isCrew">You're joining as {{ offer.crewRole || 'crew' }}.</template>
        </p>

        <ul class="terms">
          <li>
            Base fee: ${{ offer.basePayoutCad }} CAD, paid by e-transfer once you have
            {{ isCrew ? 'worked the event' : 'performed' }}.
          </li>
          <li>Commission: ${{ offer.commissionPerTicketCad }} CAD for every ticket bought with your ID code.</li>
          <li>Buyers using your ID code get ${{ offer.buyerDiscountCad }} off the ticket.</li>
          <li v-if="isCrew">You receive a complimentary crew pass, and your ID code is issued when you sign.</li>
          <li v-else>You receive a complimentary artist pass, and your ID code is issued when you sign.</li>
        </ul>

        <BashAgreement
          title="Performer and crew agreement"
          :version="offer.agreementVersion"
          :sections="artistAgreement(offer)"
        />

        <template v-if="!signed">
          <form class="stack" @submit.prevent="sign">
            <label class="field">
              <span>Type your full name to sign</span>
              <input v-model="signature" type="text" autocomplete="name" required />
            </label>
            <label class="check">
              <input v-model="agree" type="checkbox" required />
              <span>I have read the full agreement above and agree to it.</span>
            </label>
            <p v-if="error" class="error" role="alert">{{ error }}</p>
            <button type="submit" :disabled="busy">{{ busy ? 'Signing…' : 'Sign and get my code' }}</button>
          </form>
        </template>

        <template v-else>
          <p class="code-label">Your FESTIVALL ID_CODE</p>
          <p class="code">{{ offer.code }}</p>
          <p>Share this link so your fans get their discount:</p>
          <a :href="offer.promoUrl" class="link">{{ offer.promoUrl }}</a>
        </template>
      </template>
    </section>
  </main>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { THE_BASH } from '@/config/theBashConfig'
import { artistAgreement } from '@/config/bashAgreements'
import BashAgreement from '@/components/BashAgreement.vue'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'
const route = useRoute()
const code = String(route.params.code || '').toLowerCase()

const email = ref('')
const signature = ref('')
const agree = ref(false)
const offer = ref(null)
const signed = ref(false)
const isCrew = computed(() => offer.value?.role === 'crew')
const busy = ref(false)
const error = ref('')

async function post(path, body) {
  const res = await fetch(`${FUNCTIONS}/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}

async function unlock() {
  error.value = ''
  busy.value = true
  try {
    const data = await post('bashArtistOffer', { code, email: email.value })
    offer.value = data
    signed.value = data.status === 'signed'
  } catch (e) {
    error.value = e.message
  } finally {
    busy.value = false
  }
}

async function sign() {
  error.value = ''
  busy.value = true
  try {
    const data = await post('bashArtistSign', {
      code,
      email: email.value,
      signature: signature.value,
      agree: agree.value,
    })
    offer.value = data
    signed.value = true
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

.offer {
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
  gap: 1.5rem;
}

.kicker,
.code-label {
  font-size: 0.8rem;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  opacity: 0.7;
  margin: 0;
}

h1 {
  font-size: clamp(3rem, 10vw, 5rem);
  font-weight: 400;
  line-height: 1;
  margin: 0;
}

.lede,
.terms li {
  line-height: 1.5;
}

.terms {
  padding-left: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  margin: 0;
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

input[type='email'],
input[type='text'] {
  background: transparent;
  color: #fff;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
  padding: 0.5rem 0;
  font: inherit;
  font-size: 1.1rem;
}

.check {
  display: flex;
  gap: 0.6rem;
  align-items: flex-start;
  font-size: 0.9rem;
}

button {
  align-self: flex-start;
  background: #fff;
  color: #000;
  border: 0;
  padding: 0.8rem 1.6rem;
  font: inherit;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}

.error {
  color: #ff8a8a;
  margin: 0;
}

.code {
  font-size: clamp(2.5rem, 8vw, 3.5rem);
  letter-spacing: 0.2em;
  margin: 0;
}

.link {
  color: #fff;
  word-break: break-all;
}
</style>
