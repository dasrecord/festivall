<template>
  <main class="bar">
    <div class="frame" aria-hidden="true"></div>
    <section class="mat">
      <BashNav />
      <header>
        <p class="kicker">The Bash</p>
        <h1>bar scanner</h1>
      </header>

      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <div v-if="scanning" class="scanner">
        <QrcodeStream camera="environment" @detect="onDetect" @error="onCameraError" />
        <span class="corner tl" aria-hidden="true"></span>
        <span class="corner tr" aria-hidden="true"></span>
        <span class="corner bl" aria-hidden="true"></span>
        <span class="corner br" aria-hidden="true"></span>
      </div>
      <p v-if="scanning" class="hint">Scan a ticket to pour a drink.</p>

      <div v-else-if="result" class="result" :class="resultTone">
        <p class="result-title">{{ resultTitle }}</p>
        <p v-if="result.tierLabel" class="detail">{{ result.tierLabel }}</p>
        <p v-if="result.drinksLeft !== undefined" class="count">
          <span class="count-number">{{ result.drinksLeft }}</span>
          <span class="count-label">drinks left</span>
        </p>

        <div class="actions">
          <button v-if="canRedeem" class="primary" :disabled="busy" @click="redeem">Redeem drink</button>
          <button class="ghost" :disabled="busy" @click="next">Scan next</button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup>
import BashNav from '@/components/BashNav.vue'
import { computed, ref } from 'vue'
import { onAuthStateChanged } from 'firebase/auth'
import { QrcodeStream } from 'vue-qrcode-reader'
import { festivall_auth } from '@/firebase'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'
const ID_PATTERN = /^[A-Za-z0-9]{20}$/

const scanning = ref(true)
const busy = ref(false)
const error = ref('')
const result = ref(null)
const orderId = ref('')

const resultTitle = computed(() => {
  const r = result.value
  if (r?.status === 'redeemed') return 'Poured'
  if (r?.status === 'no_drinks_left') return 'No drinks left'
  if (r?.status === 'not_checked_in' || (r?.status === 'ok' && !r.checkedIn)) return 'Check in at the door'
  if (r?.status === 'not_paid') return 'Not a valid ticket'
  if (r?.status === 'not_found') return 'Ticket not found'
  return 'Drinks available'
})

const resultTone = computed(() => {
  const r = result.value
  if (r?.status === 'redeemed' || (r?.status === 'ok' && r.checkedIn)) return 'good'
  if (r?.status === 'not_checked_in' || r?.status === 'no_drinks_left' || r?.status === 'ok') return 'warn'
  return 'bad'
})

const canRedeem = computed(() => Boolean(result.value?.checkedIn) && result.value.drinksLeft > 0)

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

async function call(path, { method = 'GET' } = {}) {
  const user = await currentUser()
  if (!user) throw new Error('Please sign in as a Bash admin.')
  const token = await user.getIdToken()
  const url = `${FUNCTIONS}/${path}?id=${encodeURIComponent(orderId.value)}`
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`)
  return data
}

async function onDetect(codes) {
  const value = codes?.[0]?.rawValue?.trim() ?? ''
  if (!ID_PATTERN.test(value)) {
    error.value = 'That is not a Bash ticket code.'
    return
  }
  error.value = ''
  orderId.value = value
  scanning.value = false
  busy.value = true
  try {
    result.value = await call('bashDoorLookup')
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}

async function redeem() {
  error.value = ''
  busy.value = true
  try {
    result.value = await call('bashDoorRedeemDrink', { method: 'POST' })
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}

function next() {
  error.value = ''
  result.value = null
  orderId.value = ''
  scanning.value = true
}

function onCameraError(err) {
  error.value = err?.message || 'The camera is not available.'
}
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

.bar {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  position: relative;
  padding: clamp(3.5rem, 10vw, 5rem) 1.25rem;
}

.frame {
  position: absolute;
  inset: 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.35);
  pointer-events: none;
}

.mat {
  position: relative;
  max-width: 28rem;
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
  margin: 0 0 0.5rem;
}

h1 {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: clamp(3rem, 14vw, 4.5rem);
  font-weight: 400;
  line-height: 1;
  margin: 0;
}

.scanner {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.35);
}

.corner {
  position: absolute;
  width: 2.25rem;
  height: 2.25rem;
  border: 3px solid #fff;
  pointer-events: none;
}
.corner.tl { top: 0.75rem; left: 0.75rem; border-right: 0; border-bottom: 0; }
.corner.tr { top: 0.75rem; right: 0.75rem; border-left: 0; border-bottom: 0; }
.corner.bl { bottom: 0.75rem; left: 0.75rem; border-right: 0; border-top: 0; }
.corner.br { bottom: 0.75rem; right: 0.75rem; border-left: 0; border-top: 0; }

.hint,
.detail {
  font-size: 1rem;
  letter-spacing: 0.04em;
  margin: 0;
  opacity: 0.85;
}

.result {
  padding: 1.5rem;
  border: 1px solid currentColor;
}

.result.good { color: #7CFFA4; }
.result.warn { color: #FFD166; }
.result.bad { color: #FF7A7A; }

.result-title {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: clamp(2rem, 9vw, 2.75rem);
  line-height: 1.05;
  margin: 0 0 0.75rem;
}

.count {
  display: flex;
  align-items: baseline;
  gap: 0.75rem;
  margin: 1rem 0 0;
}

.count-number {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: clamp(4rem, 22vw, 6rem);
  line-height: 1;
  color: #fff;
}

.count-label {
  font-size: 1.1rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #fff;
}

.actions {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin-top: 1.5rem;
}

.actions button {
  padding: 1rem;
  font-family: inherit;
  font-size: 1.05rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border: 1px solid #fff;
  cursor: pointer;
}

.actions button.primary {
  background: #fff;
  color: #000;
}

.actions button.ghost {
  background: transparent;
  color: #fff;
}

.actions button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.error {
  color: #FF7A7A;
  font-size: 1rem;
  margin: 0;
}
</style>
