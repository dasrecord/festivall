<template>
  <main class="agreements" @pointermove="onMove">
    <p class="kicker">The Bash 2027 · agreements</p>
    <h1>{{ current.heading }}</h1>
    <p class="lede">{{ current.lede }}</p>
    <nav class="tabs" aria-label="Agreement type">
      <router-link
        v-for="tab in tabs"
        :key="tab.kind"
        :to="`/bash/agreements/${tab.kind}`"
        :aria-current="tab.kind === kind ? 'page' : undefined"
        :class="{ current: tab.kind === kind }"
      ><span>{{ tab.label }}</span></router-link>
    </nav>
    <BashAgreement
      :title="current.title"
      :version="current.version"
      :sections="current.sections"
    />
    <p class="note">Sample terms are shown. Each person's agreement is generated from their own offer, with their name, amounts and signing date.</p>
  </main>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import BashAgreement from '@/components/BashAgreement.vue'
import { artistAgreement, investorAgreement, AGREEMENT_VERSIONS } from '@/config/bashAgreements'

const route = useRoute()

function onMove(e) {
  const box = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - box.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - box.top}px`)
}
const kind = computed(() => (route.params.kind === 'investor' ? 'investor' : 'artist'))

const tabs = [
  { kind: 'artist', label: 'Artist and crew' },
  { kind: 'investor', label: 'Investor' },
]

const SAMPLE_ARTIST = {
  name: '[Artist name]',
  actName: '[Stage name]',
  role: 'performer',
  basePayoutCad: 50,
  commissionPerTicketCad: 3,
  buyerDiscountCad: 5,
}

const SAMPLE_INVESTOR = {
  name: '[Investor name]',
  amountCad: 1000,
  totalCapitalCad: 2000,
  inKindItems: [],
  profitSharePct: 50,
}

const current = computed(() => {
  if (kind.value === 'investor') {
    return {
      heading: 'Investor agreement',
      lede: 'What an investor agrees to when they accept an offer: the stake, the profit share, how in-kind contributions count, and how the money is paid back.',
      title: 'Investor agreement',
      version: AGREEMENT_VERSIONS.investor,
      sections: investorAgreement(SAMPLE_INVESTOR),
    }
  }
  return {
    heading: 'Artist and crew agreement',
    lede: 'What performers and crew agree to when they sign their offer: the base fee, ticket commission, buyer discount, and cancellation rules.',
    title: 'Performer and crew agreement',
    version: AGREEMENT_VERSIONS.artist,
    sections: artistAgreement(SAMPLE_ARTIST),
  }
})
</script>

<style scoped>
.agreements {
  max-width: 48rem;
  margin: 0 auto;
  padding: 3rem 1.5rem;
  min-height: 100vh;
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  background: #000;
  position: relative;
  isolation: isolate;
  overflow: hidden;
}

.agreements::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    radial-gradient(520px circle at var(--mx, 70%) var(--my, 20%), rgba(255, 255, 255, 0.22), transparent 70%),
    linear-gradient(180deg, #000 0%, #151515 55%, #000 100%);
  mix-blend-mode: screen;
  pointer-events: none;
}

.agreements::after {
  content: '';
  position: absolute;
  inset: -50%;
  z-index: -1;
  opacity: 0.18;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  mix-blend-mode: overlay;
  pointer-events: none;
}

.kicker {
  margin: 0 0 0.5rem;
  font-size: 0.75rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.6);
}

h1 {
  margin: 0 0 0.5rem;
  font-size: clamp(2rem, 6vw, 3.5rem);
  line-height: 1;
  letter-spacing: -0.02em;
  background: linear-gradient(100deg, #fff 0%, #fff 35%, #6b6b6b 70%, #000 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.lede,
.note {
  color: rgba(255, 255, 255, 0.7);
  line-height: 1.5;
}

.tabs {
  display: flex;
  gap: 0.75rem;
  margin: 1.5rem 0 0.5rem;
}

.tabs a {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: 0.4rem 0.9rem;
  border: 1px solid #fff;
  text-decoration: none;
  font-size: 0.85rem;
  letter-spacing: 0.06em;
}

.tabs a::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: #fff;
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.45s cubic-bezier(0.7, 0, 0.2, 1);
}

.tabs a:hover::before,
.tabs a:focus-visible::before,
.tabs a.current::before {
  transform: scaleX(1);
}

.tabs a span {
  display: inline-block;
  color: #fff;
  mix-blend-mode: difference;
}
</style>
