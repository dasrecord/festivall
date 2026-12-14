<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash · door</p>

      <p v-if="error" class="error">{{ error }}</p>

      <div v-if="scanning" class="scanner">
        <QrcodeStream camera="environment" @detect="onDetect" @error="onCameraError" />
        <p class="lede">Point the camera at a ticket code.</p>
      </div>

      <div v-else-if="result" class="result" :class="resultTone">
        <p class="result-title">{{ resultTitle }}</p>
        <p v-if="result.tierLabel" class="lede">{{ result.tierLabel }}</p>
        <p v-if="result.drinksLeft !== undefined" class="lede">Drinks left: {{ result.drinksLeft }}</p>

        <div class="actions">
          <button v-if="result.status === 'ok' && !result.checkedIn" :disabled="busy" @click="act('checkIn')">
            Check in
          </button>
          <button v-if="canRedeem" :disabled="busy" @click="act('redeemDrink')">Redeem drink</button>
          <button class="ghost" :disabled="busy" @click="next">Scan next</button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup>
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
  const status = result.value?.status
  if (status === 'checked_in') return 'Checked in'
  if (status === 'already_in') return 'Already checked in'
  if (status === 'redeemed') return 'Drink redeemed'
  if (status === 'no_drinks_left') return 'No drinks left'
  if (status === 'not_checked_in') return 'Check in first'
  if (status === 'not_paid') return 'Not a valid ticket'
  if (status === 'not_found') return 'Ticket not found'
  return 'Valid ticket'
})

const resultTone = computed(() => {
  const status = result.value?.status
  if (status === 'checked_in' || status === 'redeemed' || status === 'ok') return 'good'
  if (status === 'already_in' || status === 'not_checked_in') return 'warn'
  return 'bad'
})

const canRedeem = computed(() => {
  const r = result.value
  return Boolean(r?.checkedIn) && r.drinksLeft > 0
})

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

async function act(action) {
  error.value = ''
  busy.value = true
  try {
    const path = action === 'checkIn' ? 'bashDoorCheckIn' : 'bashDoorRedeemDrink'
    result.value = await call(path, { method: 'POST' })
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
.admin {
  min-height: 100vh;
  padding: 1.5rem;
}

.mat {
  max-width: 480px;
  margin: 0 auto;
}

.scanner {
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 12px;
}

.result {
  padding: 1.25rem;
  border-radius: 12px;
  border: 2px solid currentColor;
}

.result.good { color: #1f7a3a; }
.result.warn { color: #9a6b00; }
.result.bad { color: #b3261e; }

.result-title {
  font-size: 1.6rem;
  font-weight: 700;
  margin: 0 0 0.5rem;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1rem;
}

.actions button {
  flex: 1 1 auto;
  padding: 0.75rem 1rem;
  font-size: 1rem;
  border-radius: 8px;
  border: 0;
  background: currentColor;
  color: #fff;
  cursor: pointer;
}

.actions button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.actions button.ghost {
  background: transparent;
  color: inherit;
  border: 2px solid currentColor;
}

.error {
  color: #b3261e;
  font-weight: 600;
}
</style>
