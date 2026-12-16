<template>
  <nav class="bash-nav" aria-label="The Bash admin navigation">
    <router-link v-for="link in links" :key="link.to" :to="link.to" active-class="current" :aria-current="isCurrent(link) ? 'page' : undefined">
      {{ link.title }}
    </router-link>
  </nav>
</template>

<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()

const links = [
  { to: '/admin/bash', title: 'Hub' },
  { to: '/admin/bash/artists', title: 'Artists' },
  { to: '/admin/bash/door', title: 'Door' },
  { to: '/admin/bash/bar', title: 'Bar' },
  { to: '/admin/bash/budget', title: 'Budget' },
  { to: '/admin/bash/investors', title: 'Investors' },
]

const isCurrent = (link) => route.path === link.to
</script>

<style scoped>
.bash-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem 1.4rem;
  margin-bottom: 2rem;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
  font-size: 0.8rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.bash-nav a {
  color: rgba(255, 255, 255, 0.55);
  text-decoration: none;
  border-bottom: 1px solid transparent;
  padding-bottom: 0.2rem;
}

.bash-nav a:hover,
.bash-nav a:focus-visible {
  color: #fff;
}

.bash-nav a.current {
  color: #fff;
  border-bottom-color: #fff;
}
</style>
