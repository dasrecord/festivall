<script setup>
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import QRCode from 'qrcode'
import { THE_BASH } from '@/config/theBashConfig'

const FUNCTIONS = 'https://us-central1-thebashfestivall.cloudfunctions.net'
const route = useRoute()
const orderId = String(route.params.id || '')

const loading = ref(true)
const ticket = ref(null)
const error = ref('')
const qrDataUrl = ref('')

onMounted(async () => {
  try {
    const res = await fetch(`${FUNCTIONS}/bashTicket?id=${encodeURIComponent(orderId)}`)
    if (!res.ok) {
      error.value = 'We could not find that ticket.'
      return
    }
    ticket.value = await res.json()
    qrDataUrl.value = await QRCode.toDataURL(ticket.value.id, {
      width: 240,
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' },
    })
  } catch {
    error.value = 'Something went wrong loading your ticket. Please refresh.'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <main class="ticket-page">
    <p v-if="loading" class="state">Loading your ticket</p>
    <p v-else-if="error" class="state" role="alert">{{ error }}</p>

    <article v-else class="ticket" aria-label="The Bash admission ticket">
      <header class="ticket-head">
        <span class="kicker">{{ THE_BASH.tagline }}</span>
        <h1>{{ THE_BASH.name }}</h1>
      </header>

      <div class="rule" aria-hidden="true"></div>

      <dl class="details">
        <div>
          <dt>Date</dt>
          <dd>{{ THE_BASH.date }}</dd>
        </div>
        <div>
          <dt>Doors</dt>
          <dd>{{ THE_BASH.startTime }} to {{ THE_BASH.endTime }}</dd>
        </div>
        <div>
          <dt>Venue</dt>
          <dd>{{ THE_BASH.venue }}</dd>
        </div>
        <div>
          <dt>Admit</dt>
          <dd>{{ ticket.admitCount }} · {{ ticket.tierLabel }}</dd>
        </div>
        <div v-if="ticket.drinksPurchased > 0">
          <dt>Drinks left</dt>
          <dd>{{ ticket.drinksLeft }} of {{ ticket.drinksPurchased }}</dd>
        </div>
      </dl>

      <div class="qr-wrap">
        <img v-if="qrDataUrl" :src="qrDataUrl" alt="Ticket entry code" class="qr" />
        <p class="ticket-id">{{ ticket.id }}</p>
        <p class="status" :class="{ used: ticket.checkedIn }">
          {{ ticket.checkedIn ? 'Checked in' : 'Valid for entry' }}
        </p>
      </div>

      <p class="fine">19+. Present this code at the door. Refunds close {{ THE_BASH.tickets.refundCutoffDays }} days before the event.</p>
    </article>
  </main>
</template>

<style scoped>
.ticket-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 2rem 1rem;
  background: #000;
  color: #fff;
  font-family: inherit;
}

.state {
  color: #fff;
  opacity: 0.7;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-size: 0.85rem;
}

.ticket {
  position: relative;
  width: min(420px, 100%);
  padding: 2.25rem 2rem;
  background: linear-gradient(180deg, #0a0a0a 0%, #000 100%);
  border: 1px solid rgba(255, 255, 255, 0.18);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.6);
}

.ticket::before,
.ticket::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.7), transparent);
}

.ticket::before {
  top: 0.75rem;
}

.ticket::after {
  bottom: 0.75rem;
}

.kicker {
  display: block;
  font-size: 0.7rem;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  opacity: 0.6;
}

h1 {
  margin: 0.5rem 0 0;
  font-size: 2.4rem;
  font-weight: 300;
  letter-spacing: 0.02em;
  line-height: 1;
}

.rule {
  height: 1px;
  margin: 1.5rem 0;
  background: linear-gradient(90deg, #fff, transparent);
}

.details {
  display: grid;
  gap: 0.9rem;
  margin: 0;
}

.details div {
  display: grid;
  grid-template-columns: 5.5rem 1fr;
  gap: 0.75rem;
}

dt {
  font-size: 0.7rem;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  opacity: 0.55;
  padding-top: 0.2rem;
}

dd {
  margin: 0;
  font-size: 0.95rem;
}

.qr-wrap {
  margin: 2rem 0 1rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
}

.qr {
  width: 220px;
  height: 220px;
  background: #fff;
  padding: 10px;
}

.ticket-id {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  letter-spacing: 0.05em;
  opacity: 0.6;
  word-break: break-all;
  text-align: center;
}

.status {
  margin: 0;
  font-size: 0.75rem;
  letter-spacing: 0.2em;
  text-transform: uppercase;
}

.status.used {
  opacity: 0.5;
  text-decoration: line-through;
}

.fine {
  margin: 1.25rem 0 0;
  font-size: 0.72rem;
  line-height: 1.5;
  opacity: 0.5;
}
</style>
