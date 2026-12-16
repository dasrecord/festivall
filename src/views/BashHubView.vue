<template>
  <main class="admin">
    <section class="mat">
      <p class="kicker">The Bash 2027 · tools</p>
      <BashNav />
      <h1>Admin</h1>

      <nav class="tiles" aria-label="The Bash admin tools">
        <router-link v-for="tool in tools" :key="tool.to" :to="tool.to" class="tile">
          <strong>{{ tool.title }}</strong>
          <span>{{ tool.description }}</span>
        </router-link>
      </nav>
    </section>
  </main>
</template>

<script setup>
import BashNav from '@/components/BashNav.vue'

const tools = [
  { to: '/admin/bash/artists', title: 'Artists', description: 'Invite and sign DJs and crew, and manage their offers and passes.' },
  { to: '/admin/bash/door', title: 'Door', description: 'Scan tickets at the gate.' },
  { to: '/admin/bash/bar', title: 'Bar', description: 'Scan drink orders at the bar.' },
  { to: '/admin/bash/budget', title: 'Budget', description: 'Revenue, DJ and crew payouts, and expenses.' },
  { to: '/admin/bash/investors', title: 'Investors', description: 'Investor offers, scenarios, and responses.' },
]
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

.admin {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  padding: clamp(3rem, 8vw, 5rem) clamp(1.5rem, 6vw, 4rem);
}

.mat {
  max-width: 56rem;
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
  margin: 0;
}

h1 {
  font-weight: 400;
  font-size: 2rem;
  margin: 0;
}

.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: 1rem;
}

.tile {
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 1.2rem 1.3rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  color: #fff;
  text-decoration: none;
  transition: border-color 0.2s ease;
}

.tile:hover {
  border-color: rgba(255, 255, 255, 0.7);
}

.tile strong {
  font-weight: 400;
  font-size: 1.2rem;
}

.tile span {
  font-size: 0.9rem;
  line-height: 1.5;
  opacity: 0.75;
}
</style>
