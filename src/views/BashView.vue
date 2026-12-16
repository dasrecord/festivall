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

    <div v-if="showEasterEgg" class="egg" role="dialog" aria-modal="true" @pointerdown.stop>
      <div class="egg-card">
        <p class="egg-line">Wow. You must really want access real bad!</p>
        <template v-if="signedIn">
          <p class="egg-sub">Insider detected. Scanner check-in is one click away.</p>
          <RouterLink class="egg-cta" to="/login">Log in</RouterLink>
        </template>
        <template v-else>
          <p class="egg-sub">Ask us about how to win bitcoin.</p>
        </template>
        <button class="egg-close" type="button" @click="showEasterEgg = false">close</button>
      </div>
    </div>
  </main>
</template>

<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { RouterLink } from 'vue-router'
import { onAuthStateChanged } from 'firebase/auth'
import { THE_BASH } from '@/config/theBashConfig.js'
import { festivall_auth } from '@/firebase.js'

const EGG_TAPS = 21
const tapCount = ref(0)
const showEasterEgg = ref(false)
const signedIn = ref(false)
const titleEl = ref(null)
const canvasEl = ref(null)
const letters = computed(() => [...THE_BASH.name].map((c) => (c === ' ' ? '\u00a0' : c)))
const lineup = ref([])
const lineupLoading = ref(true)

let unsubscribeAuth = null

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

let rings = []

function spawnParticles(x, y) {
  for (let i = 0; i < 160; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = 3 + Math.random() * 15
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.012 + Math.random() * 0.018,
      size: 0.8 + Math.random() * 3.5,
    })
  }
  rings.push({ x, y, r: 0, life: 1 })
}

function drawParticles() {
  if (!ctx) return
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
  particles = particles.filter((p) => p.life > 0)
  rings = rings.filter((g) => g.life > 0)
  for (const g of rings) {
    g.r += 14
    g.life -= 0.035
    ctx.globalAlpha = Math.max(g.life, 0) * 0.8
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2 + g.life * 4
    ctx.beginPath()
    ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (const p of particles) {
    p.x += p.vx
    p.y += p.vy
    p.vx *= 0.955
    p.vy = p.vy * 0.955 + 0.09
    p.life -= p.decay
    ctx.globalAlpha = Math.max(p.life, 0)
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  raf = particles.length || rings.length ? requestAnimationFrame(drawParticles) : 0
}

function shakeStage(el) {
  el.animate(
    [
      { transform: 'translate(0, 0)' },
      { transform: 'translate(-9px, 5px)' },
      { transform: 'translate(8px, -6px)' },
      { transform: 'translate(-6px, -3px)' },
      { transform: 'translate(4px, 4px)' },
      { transform: 'translate(0, 0)' },
    ],
    { duration: 420, easing: 'ease-out' },
  )
}

function explodeTitle(x, y) {
  const els = titleEl.value?.querySelectorAll('.letter') ?? []
  els.forEach((el) => {
    const r = el.getBoundingClientRect()
    const dx = r.left + r.width / 2 - x
    const dy = r.top + r.height / 2 - y
    const dist = Math.hypot(dx, dy) || 1
    const push = 420 / Math.max(dist / 100, 1)
    const tx = (dx / dist) * push + (Math.random() - 0.5) * 80
    const ty = (dy / dist) * push + (Math.random() - 0.5) * 80
    const rot = (Math.random() - 0.5) * 140
    el.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
        { transform: `translate(${tx}px, ${ty}px) rotate(${rot}deg) scale(1.3)`, opacity: 0.1, offset: 0.35 },
        { transform: `translate(${tx * 0.2}px, ${ty * 0.2}px) rotate(${rot * 0.2}deg) scale(0.9)`, opacity: 0.8, offset: 0.7 },
        { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
      ],
      { duration: 1900, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
  })
}

function onTap(e) {
  tapCount.value += 1
  if (tapCount.value === EGG_TAPS) showEasterEgg.value = true
  if (reduceMotion) return
  spawnParticles(e.clientX, e.clientY)
  explodeTitle(e.clientX, e.clientY)
  shakeStage(e.currentTarget)
  if (!raf) raf = requestAnimationFrame(drawParticles)
}

onMounted(() => {
  ctx = canvasEl.value?.getContext('2d') ?? null
  resizeCanvas()
  window.addEventListener('resize', resizeCanvas)
  unsubscribeAuth = onAuthStateChanged(festivall_auth, (user) => {
    signedIn.value = !!user
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', resizeCanvas)
  cancelAnimationFrame(raf)
  unsubscribeAuth?.()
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
  font-size: clamp(2.4rem, min(13.6vw, (100vw - 5rem) / 5.9), 10.9rem);
  font-weight: normal;
  letter-spacing: 0.04em;
  line-height: 0.95;
  white-space: nowrap;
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

.egg {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 1.5rem;
  background: rgba(0, 0, 0, 0.82);
  backdrop-filter: blur(14px);
}

.egg-card {
  max-width: 28rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 2rem;
  border: 1px solid rgba(255, 255, 255, 0.5);
  text-align: center;
  background: #000;
}

.egg-line {
  font-size: 1.4rem;
  line-height: 1.2;
  margin: 0;
}

.egg-sub {
  margin: 0;
  opacity: 0.7;
}

.egg-cta,
.egg-close {
  align-self: center;
  padding: 0.6rem 1.2rem;
  border: 1px solid #fff;
  color: #fff;
  background: transparent;
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}

.egg-cta:hover,
.egg-close:hover {
  background: #fff;
  color: #000;
}
</style>
