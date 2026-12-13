<template>
  <div class="stripe-return">
    <img :src="festivall_emblem" style="width: 100px" alt="Festivall Emblem" class="emblem" />
    <h1>Reunion Festival</h1>
    <h3>Your payment was not completed.</h3>
    <p>No charge was made. Your order is saved, so you can return to it and try again.</p>
    <router-link v-if="idCode" class="action-link" :to="`/reunionticket/${idCode}`">Back to my order</router-link>
    <router-link v-else class="action-link" to="/reuniontickets">Back to tickets</router-link>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import festivall_emblem from '@/assets/images/festivall_emblem_black.png'

const route = useRoute()
const idCode = computed(() => (/^[a-z0-9]{5}$/.test(route.query.id_code || '') ? route.query.id_code : ''))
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

.action-link {
  display: inline-block;
  margin-top: 1rem;
  color: var(--reunion-frog-green);
  font-weight: bold;
}
</style>
