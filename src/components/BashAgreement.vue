<template>
  <section class="agreement" :aria-label="title">
    <header>
      <p class="kicker">{{ title }}</p>
      <p class="version">Version {{ version }}</p>
    </header>
    <div class="body" tabindex="0">
      <template v-for="section in sections" :key="section.heading">
        <h3>{{ section.heading }}</h3>
        <p v-for="(paragraph, i) in section.text ?? []" :key="i">{{ paragraph }}</p>
        <ul v-if="section.bullets?.length">
          <li v-for="(bullet, i) in section.bullets" :key="i">{{ bullet }}</li>
        </ul>
      </template>
    </div>
  </section>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  version: { type: String, required: true },
  sections: { type: Array, required: true },
})
</script>

<style scoped>
.agreement {
  margin: 1.5rem 0;
  border: 1px solid rgba(255, 255, 255, 0.2);
  padding: 1rem 1.2rem;
  font-family: 'Quasimoda Light', 'Helvetica Neue', Arial, sans-serif;
}

header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 1rem;
  margin-bottom: 0.75rem;
}

.kicker,
.version {
  margin: 0;
  font-size: 0.75rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.6);
}

.body {
  max-height: 24rem;
  overflow-y: auto;
  padding-right: 0.5rem;
  font-size: 0.9rem;
  line-height: 1.5;
  color: rgba(255, 255, 255, 0.85);
}

h3 {
  margin: 1rem 0 0.3rem;
  font-size: 0.8rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #fff;
}

p {
  margin: 0 0 0.4rem;
}

ul {
  margin: 0.3rem 0 0.4rem;
  padding-left: 1.2rem;
}
</style>
