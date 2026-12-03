<template>
  <main class="portfolio">
    <div class="shell">
      <header class="masthead">
        <RouterLink to="/dasrecord">Das Record</RouterLink>
        <a :href="bookingEmail">Booking inquiries ↗</a>
      </header>

      <section class="hero" aria-labelledby="portfolio-title">
        <div class="hero-copy">
          <p class="eyebrow">Prasenjit Das / Saskatchewan, Canada</p>
          <h1 id="portfolio-title">Das Record<span>.</span></h1>
          <p class="intro">DJ, turntablist &amp; producer</p>
          <p class="lede">From late-night residencies and repeat club bookings to multi-day festivals. Explore the rooms, the lineups, and the music behind Das Record.</p>
          <div class="actions">
            <a class="button primary" :href="bookingEmail">Book Das Record ↗</a>
            <a class="button secondary" href="https://soundcloud.com/dasrecord">Listen on SoundCloud ↗</a>
          </div>
        </div>
        <img :src="soundcheck" alt="Prasenjit Das at soundcheck" width="480" height="720" fetchpriority="high" />
      </section>

      <dl class="stats" aria-label="Show archive at a glance">
        <div><dt>Archived shows</dt><dd>{{ shows.length }}</dd></div>
        <div><dt>Archive span</dt><dd>{{ stats.yearRange }}</dd></div>
        <div><dt>Haven residency bookings</dt><dd>{{ recurring[0].count }}</dd></div>
      </dl>

      <section class="section" aria-labelledby="selected-title">
        <p class="eyebrow">Selected bookings</p>
        <h2 id="selected-title">Club nights &amp; festivals</h2>
        <div class="cards">
          <article v-for="({ kind, show }) in highlights" :key="show.date" class="card">
            <p class="eyebrow">{{ kind }}</p>
            <h3>{{ show.title }}</h3>
            <p>{{ [show.venue, show.city].filter(Boolean).join(' · ') }}</p>
            <time :datetime="show.date">{{ show.displayDate }}</time>
          </article>
        </div>
      </section>

      <section class="section" aria-labelledby="return-title">
        <p class="eyebrow">Repeat bookings</p>
        <h2 id="return-title">Back in the booth</h2>
        <ul class="repeat-list">
          <li v-for="venue in recurring" :key="venue.label">
            <span>{{ venue.label }}</span><strong>{{ venue.count }} booking dates</strong>
          </li>
        </ul>
      </section>

      <section class="section" aria-labelledby="archive-title">
        <p class="eyebrow">Performance archive</p>
        <h2 id="archive-title">Browse the shows</h2>
        <div class="filters">
          <label>Search shows
            <input v-model="query" type="search" placeholder="Venue, city, artist, or tag" />
          </label>
          <label>Year
            <select v-model="year">
              <option value="">All years</option>
              <option v-for="option in years" :key="option">{{ option }}</option>
            </select>
          </label>
        </div>
        <p class="result-count" role="status">Showing {{ visible.length }} of {{ matches.length }} matching shows</p>
        <ul v-if="visible.length" class="archive-list">
          <li v-for="({ show, key }) in visible" :key="key">
            <time :datetime="show.date">{{ show.displayDate }}</time>
            <div>
              <strong>{{ show.title }}</strong>
              <p v-if="show.venue || show.city">{{ [show.venue, show.city].filter(Boolean).join(' · ') }}</p>
            </div>
          </li>
        </ul>
        <p v-else>No shows match these filters.</p>
        <button v-if="visible.length < matches.length" type="button" class="button secondary" @click="limit += pageSize">
          Show {{ Math.min(pageSize, matches.length - visible.length) }} more
        </button>
      </section>

      <footer class="contact">
        <h2>Bring Das Record to your room.</h2>
        <p>Send your date, venue, set length, and budget to start the conversation.</p>
        <a class="button primary" :href="bookingEmail">Send a booking inquiry ↗</a>
      </footer>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useHead } from '@vueuse/head'
import soundcheck from '@/assets/images/das_record/pd_soundcheck.jpg'
import showData from '@/data/shows.json'

const { shows, stats } = showData
const title = 'Das Record — Performances & Bookings'
const description = 'Explore Das Record’s club nights, DJ residencies and festival bookings. Listen to the music, browse the show archive, and inquire about booking.'
const url = 'https://festivall.ca/dasrecord/performances'
useHead({
  title,
  meta: [
    { name: 'description', content: description },
    { property: 'og:title', content: title },
    { property: 'og:description', content: description },
    { property: 'og:url', content: url },
    { property: 'og:image', content: 'https://festivall.ca/dasrecord_preview.png' },
  ],
})

const bookingEmail = `mailto:dasrecord@festivall.ca?subject=${encodeURIComponent('Das Record booking inquiry')}&body=${encodeURIComponent('Hi Prasenjit,\n\nI’m interested in booking Das Record.\n\nEvent date:\nVenue and city:\nSet length:\nBudget:\n\nThanks!')}`
const featured = [
  { date: '2025-10-17', title: 'Green Room', kind: 'Club night' },
  { date: '2025-08-08', title: 'Boiler Room', kind: 'Two-night booking' },
  { date: '2026-07-30', title: 'Emotion Festival', kind: 'Festival appearance' },
]
const highlights = featured.flatMap(({ date, title, kind }) => {
  const show = shows.find(s => s.date === date && s.title === title)
  return show ? [{ kind, show }] : []
})
const recurring = [
  { label: 'Haven Residency', venues: ['haven'] },
  { label: 'Congress Beer House', venues: ['congressbeerhouse'] },
  { label: 'Bon Temps Cafe', venues: ['bontempscafe'] },
  { label: 'Finn’s Irish Pub', venues: ['finnsirishpub'] },
].map(({ label, venues }) => ({
  label,
  count: new Set(shows.filter(s => venues.includes(s.venue.toLowerCase().replace(/[^a-z0-9]/g, ''))).map(s => s.date)).size,
}))

const pageSize = 12
const limit = ref(pageSize)
const query = ref('')
const year = ref('')
const newest = shows.map((show, key) => ({ show, key })).reverse()
const years = [...new Set(newest.map(({ show }) => show.date.slice(0, 4)))]
const matches = computed(() => {
  const terms = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return newest.filter(({ show }) => {
    if (year.value && !show.date.startsWith(year.value)) return false
    const text = [show.title, show.venue, show.city, ...show.tags].join(' ').toLowerCase()
    return terms.every(term => text.includes(term))
  })
})
const visible = computed(() => matches.value.slice(0, limit.value))
watch([query, year], () => { limit.value = pageSize })
</script>

<style scoped>
.portfolio {
  --paper: #f7ede2;
  --muted: #c8b9af;
  --accent: #ffad77;
  --line: #56413b;
  background: #1b1416;
  color: var(--paper);
  min-height: 100vh;
  font: 1rem/1.55 system-ui, sans-serif;
}
.shell { max-width: 72rem; margin: auto; padding: 0 clamp(1rem, 5vw, 4rem); }
.masthead, .actions, .filters { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem 1rem; }
.masthead { justify-content: space-between; padding: 1rem 0; border-bottom: 1px solid var(--line); }
.masthead a { color: var(--paper); text-underline-offset: .25em; }
.hero { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); align-items: center; gap: clamp(1.5rem, 5vw, 5rem); padding: clamp(2rem, 6vw, 5rem) 0; }
.hero img { display: block; width: 100%; height: auto; aspect-ratio: 4 / 5; object-fit: cover; object-position: center 35%; border: 1px solid var(--line); border-radius: .5rem; }
.eyebrow { color: var(--accent); font-size: .75rem; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; }
h1, h2, h3, p, dl, dd, ul { margin: 0; }
h1 { margin: .55rem 0; color: var(--paper); font-size: clamp(3rem, 9.5vw, 7rem); line-height: .96; letter-spacing: -.075em; }
h1 span { color: var(--accent); }
h2 { color: var(--paper); font-size: clamp(1.8rem, 5vw, 3.2rem); line-height: 1.12; letter-spacing: -.045em; }
h3 { color: var(--paper); font-size: 1.35rem; line-height: 1.2; margin: .4rem 0; }
.intro { font-size: clamp(1.1rem, 3vw, 1.65rem); font-weight: 650; }
.lede { color: var(--muted); margin: 1rem 0 1.5rem; max-width: 39ch; }
.button { display: inline-block; font: inherit; font-weight: 700; text-decoration: none; padding: .65rem 1rem; border: 1px solid; border-radius: .3rem; cursor: pointer; }
.primary { color: #271715; background: var(--accent); border-color: var(--accent); }
.secondary { color: var(--paper); background: transparent; border-color: var(--line); }
.primary:hover, .secondary:hover { color: #271715; background: var(--paper); border-color: var(--paper); }
.portfolio :focus-visible { outline: 2px solid var(--accent); outline-offset: 4px; }
.stats, .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .75rem; }
.stats { padding: 1rem 0; border-block: 1px solid var(--line); }
.stats div { display: flex; flex-direction: column-reverse; }
.stats dt, .card p:not(.eyebrow), .card time, .archive-list p, .archive-list time, .result-count, .contact p { color: var(--muted); }
.stats dd { color: var(--accent); font-size: clamp(1.15rem, 4vw, 2.45rem); font-weight: 700; }
.section, .contact { padding: clamp(2rem, 5vw, 4rem) 0; border-bottom: 1px solid var(--line); }
.section h2 { margin: .3rem 0 1.25rem; }
.card { background: #2b2023; border: 1px solid var(--line); border-radius: .4rem; padding: 1.15rem; }
.card time { display: block; margin-top: .75rem; font-size: .9rem; }
.repeat-list, .archive-list { padding: 0; list-style: none; }
.repeat-list li, .archive-list li { padding: .65rem 0; border-top: 1px solid var(--line); }
.repeat-list li { display: flex; justify-content: space-between; gap: .75rem; }
.repeat-list strong { color: var(--accent); text-align: right; }
.filters { align-items: flex-end; }
.filters label { display: grid; gap: .25rem; }
.filters label:first-child { flex: 1 1 16rem; }
.filters input, .filters select { min-width: 0; background: #2b2023; color: var(--paper); border: 1px solid var(--line); border-radius: .3rem; padding: .6rem .75rem; font: inherit; }
.filters input::placeholder { color: var(--muted); }
.result-count { margin: .75rem 0; }
.archive-list li { display: grid; grid-template-columns: minmax(8rem, 1fr) 4fr; gap: .15rem 1rem; }
.archive-list + .button, .contact .button { margin-top: 1rem; }
.contact p { margin-top: .6rem; }
@media (max-width: 640px) {
  .hero, .cards, .archive-list li { grid-template-columns: 1fr; }
  .hero img { aspect-ratio: 5 / 4; }
  .stats dt { font-size: .8rem; }
}
</style>
