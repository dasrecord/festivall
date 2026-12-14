<template>
  <main class="bash">
    <section class="hero">
      <img class="hero-overlay" :src="postOverlay" alt="" />
      <p class="kicker">{{ THE_BASH.tagline }}</p>
      <h1 class="title">{{ THE_BASH.name }}</h1>
      <p class="meta">{{ THE_BASH.date }}</p>
      <p class="meta">{{ THE_BASH.startTime }} – {{ THE_BASH.endTime }}</p>
    </section>

    <section class="block">
      <p class="label">Venue</p>
      <p class="value">{{ THE_BASH.venue }}</p>
      <p class="value">{{ THE_BASH.address.street }}, {{ THE_BASH.address.city }}, {{ THE_BASH.address.province }} {{ THE_BASH.address.postalCode }}</p>
      <div class="links">
        <a :href="THE_BASH.googleMapsUrl" target="_blank" rel="noopener">Google Maps</a>
        <a :href="THE_BASH.appleMapsUrl" target="_blank" rel="noopener">Apple Maps</a>
      </div>
    </section>

    <section class="block">
      <p class="label">Lineup</p>
      <ul class="lineup">
        <li v-for="name in THE_BASH.lineup.artists" :key="name">{{ name }}</li>
      </ul>
    </section>

    <footer class="footer">
      <p>{{ THE_BASH.name }} · {{ THE_BASH.tagline }}</p>
    </footer>
  </main>
</template>

<script setup>
import { THE_BASH } from '@/config/theBashConfig.js'
import postOverlay from '@/assets/images/thebash/portrait_post_overlay.png'
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

.bash {
  min-height: 100vh;
  background: #000;
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  padding: clamp(1.5rem, 5vw, 4rem);
  display: flex;
  flex-direction: column;
  gap: clamp(3rem, 8vw, 6rem);
}

.hero {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
}

.hero-overlay {
  display: block;
  width: 100%;
  max-width: 360px;
  height: auto;
  margin-bottom: 1.5rem;
  opacity: 0.9;
}

.kicker,
.meta,
.label,
.value,
.lineup li,
.footer p {
  margin: 0;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.kicker {
  font-size: 0.8rem;
  opacity: 0.7;
}

.title {
  margin: 0;
  font-size: clamp(3rem, 12vw, 9rem);
  font-weight: normal;
  letter-spacing: 0.04em;
  line-height: 0.95;
}

.meta,
.value {
  font-size: 0.95rem;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
  border-top: 1px solid rgba(255, 255, 255, 0.2);
  padding-top: 1.25rem;
}

.label {
  font-size: 0.75rem;
  opacity: 0.6;
}

.links {
  display: flex;
  gap: 1.5rem;
  margin-top: 0.5rem;
  font-size: 0.85rem;
}

.links a {
  color: #fff;
  text-decoration: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.5);
}

.lineup {
  list-style: none;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.footer {
  margin-top: auto;
  font-size: 0.7rem;
  opacity: 0.5;
}
</style>
