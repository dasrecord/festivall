<template>
  <main class="bash" @pointerdown="onTap">
    <div class="frame" aria-hidden="true"></div>
    <canvas ref="canvasEl" class="burst" aria-hidden="true"></canvas>
    <section class="hero">
      <p class="wordmark">are you ready?</p>
      <h1 ref="titleEl" class="title" :aria-label="THE_BASH.name"><span v-for="(ch, i) in letters" :key="i" class="letter" aria-hidden="true">{{ ch }}</span></h1>
      <p class="meta">{{ THE_BASH.date }}</p>
      <p class="meta">{{ THE_BASH.startTime }} – {{ THE_BASH.endTime }}</p>
      <div class="links">
        <RouterLink to="/bash/tickets">Get tickets</RouterLink>
      </div>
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
      <ul v-if="lineup.length" class="lineup">
        <li v-for="name in lineup" :key="name">{{ name }}</li>
      </ul>
      <p v-else class="value">{{ lineupLoading ? '' : 'T.B.A.' }}</p>
    </section>

    <footer class="footer">
      <p>{{ THE_BASH.name }} · {{ THE_BASH.tagline }}</p>
    </footer>
  </main>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { RouterLink } from 'vue-router'
import { THE_BASH } from '@/config/theBashConfig.js'

const titleEl = ref(null)
const canvasEl = ref(null)
const letters = computed(() => [...THE_BASH.name].map((c) => (c === ' ' ? '\u00a0' : c)))
const lineup = ref([])
const lineupLoading = ref(true)

// Only signed artists appear; a failed request shows the same empty state rather than unsigned names.
async function loadLineup() {
  try {
    const res = await fetch('https://us-central1-thebashfestivall.cloudfunctions.net/bashLineup')
    if (!res.ok) throw new Error(`Lineup request failed: ${res.status}`)
    const data = await res.json()
    lineup.value = Array.isArray(data.artists) ? data.artists : []
  } catch {
    lineup.value = []
  } finally {
    lineupLoading.value = false
  }
}
onMounted(loadLineup)

const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

let ctx = null
let particles = []
let raf = 0

function resizeCanvas() {
  const canvas = canvasEl.value
  if (!canvas) return
  canvas.width = window.innerWidth * window.devicePixelRatio
  canvas.height = window.innerHeight * window.devicePixelRatio
  ctx?.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0)
}

function spawnParticles(x, y) {
  for (let i = 0; i < 48; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = 2 + Math.random() * 6
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      size: 1 + Math.random() * 2.5,
    })
  }
}

function drawParticles() {
  if (!ctx) return
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
  particles = particles.filter((p) => p.life > 0)
  for (const p of particles) {
    p.x += p.vx
    p.y += p.vy
    p.vx *= 0.97
    p.vy = p.vy * 0.97 + 0.05
    p.life -= 0.02
    ctx.globalAlpha = Math.max(p.life, 0)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  raf = particles.length ? requestAnimationFrame(drawParticles) : 0
}

function explodeTitle(x, y) {
  const els = titleEl.value?.querySelectorAll('.letter') ?? []
  els.forEach((el) => {
    const r = el.getBoundingClientRect()
    const dx = r.left + r.width / 2 - x
    const dy = r.top + r.height / 2 - y
    const dist = Math.hypot(dx, dy) || 1
    const push = 180 / Math.max(dist / 100, 1)
    const tx = (dx / dist) * push + (Math.random() - 0.5) * 40
    const ty = (dy / dist) * push + (Math.random() - 0.5) * 40
    const rot = (Math.random() - 0.5) * 60
    el.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg)`, opacity: 0.15, offset: 0.4 },
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
      ],
      { duration: 1600, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
  })
}

function onTap(e) {
  if (reduceMotion) return
  spawnParticles(e.clientX, e.clientY)
  explodeTitle(e.clientX, e.clientY)
  if (!raf) raf = requestAnimationFrame(drawParticles)
}

onMounted(() => {
  ctx = canvasEl.value?.getContext('2d') ?? null
  resizeCanvas()
  window.addEventListener('resize', resizeCanvas)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeCanvas)
  cancelAnimationFrame(raf)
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

.bash {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 30%, #4a4a4a 62%, #bdbdbd 85%, #e6e6e6 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  padding: clamp(4.5rem, 12vw, 8rem) clamp(2.5rem, 9vw, 7rem);
  display: flex;
  flex-direction: column;
  gap: clamp(3rem, 8vw, 6rem);
  position: relative;
}

.burst {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 2;
}

.letter {
  display: inline-block;
  will-change: transform;
}

/* Hairline sits in the outer margin like a frame; content stays inside the mat. */
.frame {
  position: absolute;
  inset: clamp(1rem, 2.5vw, 1.75rem);
  border: 1px solid rgba(255, 255, 255, 0.35);
  mix-blend-mode: difference;
  pointer-events: none;
}

.wordmark {
  margin: 0 0 1rem;
  font-size: clamp(0.9rem, 2.4vw, 1.4rem);
  letter-spacing: 0.6em;
  mix-blend-mode: difference;
}

.hero {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.5rem;
  margin-top: auto;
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
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: clamp(3.96rem, 13.6vw, 10.9rem);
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

/* Section headings only, so the body keeps Quasimoda. */
.label {
  font-family: 'Zen Tokyo Zoo', 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: 0.85rem;
  opacity: 0.8;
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
