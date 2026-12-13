<template>
  <div class="stripe-return">
    <img :src="festivall_emblem" style="width: 100px" alt="Festivall Emblem" class="emblem" />
    <h1>Reunion Festival</h1>
    <h3>Thanks, your payment was received.</h3>
    <p>
      Payment confirmation can take a moment. Once it is confirmed, your ticket will be ready on
      the ticket login page.
    </p>
    <template v-if="idCode">
      <p class="label">Your ID code</p>
      <p class="id-code">{{ idCode }}</p>
      <button type="button" class="copy-button" @click="copyIdCode">
        {{ copied ? 'Copied!' : 'Copy ID code' }}
      </button>
      <p>Paste this code on the ticket login page to open your ticket.</p>
      <router-link class="action-link" to="/reunionticket">Go to ticket login</router-link>
    </template>
    <router-link v-else class="action-link" to="/reuniontickets">Back to tickets</router-link>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import festivall_emblem from '@/assets/images/festivall_emblem_black.png'

const route = useRoute()
const idCode = computed(() => (/^[a-z0-9]{5}$/.test(route.query.id_code || '') ? route.query.id_code : ''))
const copied = ref(false)

async function copyIdCode() {
  await navigator.clipboard.writeText(idCode.value)
  copied.value = true
}
</script>

<style scoped>
.stripe-return {
  padding: 2rem;
  background-color: #f9f9f9;
  color: #333;
  border-radius: 10px;
  box-shadow: 0 4px 8px rgba(0, 0, 0, 0.1);
  max-width: 400px;
  margin: 2rem auto;
  text-align: center;
}

h1 {
  color: var(--reunion-frog-green);
}

.label {
  margin-bottom: 0.25rem;
  font-size: 0.9rem;
  color: #666;
}

.id-code {
  display: inline-block;
  padding: 0.5rem 1rem;
  border: 2px solid var(--reunion-frog-green);
  border-radius: 5px;
  font-family: monospace;
  font-size: 2rem;
  font-weight: bold;
  letter-spacing: 0.2em;
}

.copy-button {
  margin: 1rem 0;
  padding: 0.75rem 1.5rem;
  background-color: var(--reunion-frog-green);
  color: #fff;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  transition: background-color 0.3s ease;
}

.copy-button:hover {
  background-color: #404224;
}

.action-link {
  display: inline-block;
  margin-top: 1rem;
  color: var(--reunion-frog-green);
  font-weight: bold;
}
</style>
