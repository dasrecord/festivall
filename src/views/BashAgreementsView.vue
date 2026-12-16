<template>
  <main class="agreements">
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
      >{{ tab.label }}</router-link>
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
  background: linear-gradient(180deg, #0b0b12 0%, #1a1027 100%);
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
  font-size: 2rem;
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
  padding: 0.4rem 0.9rem;
  border: 1px solid rgba(255, 255, 255, 0.25);
  color: #fff;
  text-decoration: none;
  font-size: 0.85rem;
  letter-spacing: 0.06em;
}

.tabs a.current {
  background: rgba(255, 255, 255, 0.12);
}
</style>
