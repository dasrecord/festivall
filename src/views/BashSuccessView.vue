<template>
  <main class="success">
    <div class="frame" aria-hidden="true"></div>
    <section class="mat">
      <p class="kicker">{{ THE_BASH.date }}</p>
      <h1>You're in.</h1>
      <p>Your payment went through. Your receipt comes from Stripe by email.</p>
      <router-link to="/bash" class="back">Back to The Bash</router-link>
    </section>
  </main>
</template>

<script setup>
import { THE_BASH } from '@/config/theBashConfig'
</script>

<style scoped>
@font-face {
  font-family: 'Quasimoda Light';
  src: url('/fonts/Quasimoda-Light.otf') format('opentype');
  font-display: swap;
}

.success {
  min-height: 100vh;
  background: linear-gradient(to top, #000 0%, #0d0d0d 40%, #2a2a2a 75%, #4a4a4a 100%);
  color: #fff;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  position: relative;
  padding: clamp(4.5rem, 12vw, 8rem) clamp(2.5rem, 9vw, 7rem);
}

.frame {
  position: absolute;
  inset: 1.25rem;
  border: 1px solid rgba(255, 255, 255, 0.35);
  pointer-events: none;
}

.mat {
  max-width: 34rem;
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
}

h1 {
  font-size: clamp(3rem, 10vw, 5rem);
  font-weight: 400;
  line-height: 1;
  margin: 0;
}

.back {
  color: #fff;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  font-size: 0.85rem;
}
</style>
