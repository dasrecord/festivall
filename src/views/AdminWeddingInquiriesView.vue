<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { collection, doc, getDocs, orderBy, query, updateDoc } from 'firebase/firestore'
import { festivall_db } from '@/firebase.js'

type Inquiry = {
  id: string
  status: string
  coupleNames?: string
  contactName?: string
  email?: string
  phone?: string
  weddingDate?: string
  venueCity?: string
  venueName?: string
  services?: string[]
  hours?: number
  guestCount?: string
  notes?: string
  estimate?: { total: number }
  createdAt?: { toDate: () => Date }
  [key: string]: unknown
}

const STATUSES = ['new', 'contacted', 'quoted', 'booked', 'declined']
const inquiries = ref<Inquiry[]>([])
const loading = ref(true)
const error = ref('')
const expanded = ref<string | null>(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const snapshot = await getDocs(
      query(collection(festivall_db, 'wedding_inquiries'), orderBy('createdAt', 'desc'))
    )
    inquiries.value = snapshot.docs.map((item) => ({ ...(item.data() as Inquiry), id: item.id }))
  } catch (cause) {
    console.error('Unable to load wedding inquiries:', cause)
    error.value = 'Could not load inquiries. Make sure you are signed in as an admin.'
  } finally {
    loading.value = false
  }
}

async function setStatus(item: Inquiry, status: string) {
  try {
    await updateDoc(doc(festivall_db, 'wedding_inquiries', item.id), { status })
    item.status = status
  } catch (cause) {
    console.error('Unable to update status:', cause)
    error.value = 'Could not update that inquiry.'
  }
}

function formatDate(item: Inquiry) {
  return item.createdAt?.toDate?.().toLocaleString() ?? ''
}

onMounted(load)
</script>

<template>
  <main class="wedding-admin">
    <RouterLink to="/dashboard" class="back-link">← Dashboard</RouterLink>
    <h1>Wedding inquiries</h1>
    <p v-if="error" class="notice notice--error" role="alert">{{ error }}</p>
    <p v-if="loading">Loading…</p>
    <p v-else-if="!inquiries.length">No inquiries yet.</p>

    <table v-else>
      <thead>
        <tr>
          <th>Received</th>
          <th>Couple / contact</th>
          <th>Date</th>
          <th>Venue</th>
          <th>Estimate</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="item in inquiries" :key="item.id">
          <tr @click="expanded = expanded === item.id ? null : item.id" class="row">
            <td>{{ formatDate(item) }}</td>
            <td>
              {{ item.coupleNames || item.contactName }}<br />
              <small>{{ item.email }} {{ item.phone }}</small>
            </td>
            <td>{{ item.weddingDate }}</td>
            <td>{{ item.venueName }} {{ item.venueCity }}</td>
            <td>${{ item.estimate?.total?.toFixed(2) }}</td>
            <td @click.stop>
              <select :value="item.status" @change="setStatus(item, ($event.target as HTMLSelectElement).value)">
                <option v-for="status in STATUSES" :key="status" :value="status">{{ status }}</option>
              </select>
            </td>
          </tr>
          <tr v-if="expanded === item.id">
            <td colspan="6">
              <pre>{{ JSON.stringify(item, (key, value) => (key === 'createdAt' || key === 'id' ? undefined : value), 2) }}</pre>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
  </main>
</template>

<style scoped>
.wedding-admin {
  --cream: #f6efe0;
  --beige: #ebe0c8;
  --ink: #141414;
  --body: #2b2822;
  --muted: #6e6556;
  --gold: #b8922e;
  --gold-light: #f1d98a;
  max-width: 1100px;
  margin: 0 auto;
  padding: 2rem 1.25rem;
  background: linear-gradient(180deg, var(--cream), var(--beige));
  color: var(--body);
  min-height: 100vh;
  box-sizing: border-box;
  font-family: Georgia, 'Times New Roman', serif;
}
h1 {
  color: var(--ink);
  font-weight: 400;
}
a,
.back-link {
  color: var(--gold);
}
table {
  width: 100%;
  border-collapse: collapse;
  background: #ffffff;
  border: 1px solid #e4d8bd;
}
th {
  color: var(--ink);
  border-bottom: 2px solid var(--gold);
  background: #faf6ec;
}
th,
td {
  text-align: left;
  padding: 0.6rem 0.75rem;
  border-bottom: 1px solid #efe6d2;
  vertical-align: top;
  color: var(--body);
}
small {
  color: var(--muted);
}
.row {
  cursor: pointer;
}
.row:hover td {
  background: #fbf7ee;
}
select {
  background: #ffffff;
  color: var(--ink);
  border: 1px solid #cdbf9f;
  border-radius: 4px;
  padding: 0.3rem;
  font: inherit;
}
pre {
  white-space: pre-wrap;
  font-size: 0.8rem;
  color: var(--body);
  background: #faf6ec;
  border: 1px solid #efe6d2;
  padding: 0.75rem;
  border-radius: 4px;
}
.notice--error {
  color: #9b2c1f;
}
</style>
