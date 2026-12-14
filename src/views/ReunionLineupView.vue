<template>
  <div class="basic">
    <img
      :src="reunion_emblem"
      alt="Reunion Emblem"
      class="reunion-emblem"
      style="cursor: pointer; width: 100%; max-width: 600px"
      @click="$router.push('/reunion')"
    />
    <p>{{ new Date().getFullYear() }} LINEUP</p>

    <!-- ── My Schedule ─────────────────────────────────────────────── -->
    <div class="my-schedule">
      <button class="my-schedule-toggle" @click="myScheduleOpen = !myScheduleOpen">
        <span>★ MY SCHEDULE</span>
        <span class="toggle-chevron" :class="{ open: myScheduleOpen }">▾</span>
      </button>
      <div v-if="myScheduleOpen" class="my-schedule-body">
        <p v-if="!starredEvents.length" class="no-starred">No acts starred yet — tap ☆ on any act to add it here.</p>
        <lineup-day v-else :events="starredEvents" :loading="loading" class="setinfo" />
      </div>
    </div>

    <div class="main-stage">
      <!-- Toggle Buttons -->
      <div class="toggle-buttons">
        <button @click="toggleDay('friday')">Friday</button>
        <button @click="toggleDay('saturday')">Saturday</button>
        <button @click="toggleDay('sunday')">Sunday</button>
        <button @click="toggleDay('monday')">Monday</button>
      </div>
      <div v-if="isAdmin" class="admin-mode-badge">
        ⚙ ADMIN MODE
        <button
          class="admin-filter-toggle"
          :class="{ active: showAllActs }"
          @click="showAllActs = !showAllActs"
        >
          {{ showAllActs ? 'ALL ACTS' : 'SIGNED ONLY' }}
        </button>
      </div>
      <div class="days">
        <!-- Day sections with filtered events -->
        <div v-if="showDays.friday" class="day">
          <h2 v-if="!isAdmin">FRIDAY</h2>
          <AdminLineupTimeline v-if="isAdmin" :events="getFridayEvents" :all-events="events" :date="REUNION_FESTIVAL.fridayDate" day="FRIDAY" :schedule="REUNION_FESTIVAL.schedule" :source="lineupSource" />
          <lineup-day v-else :events="getFridayEvents" :loading="loading" class="setinfo" />
        </div>

        <div v-if="showDays.saturday" class="day">
          <h2 v-if="!isAdmin">SATURDAY</h2>
          <AdminLineupTimeline v-if="isAdmin" :events="getSaturdayEvents" :all-events="events" :date="REUNION_FESTIVAL.saturdayDate" day="SATURDAY" :schedule="REUNION_FESTIVAL.schedule" :source="lineupSource" />
          <lineup-day v-else :events="getSaturdayEvents" :loading="loading" class="setinfo" />
        </div>

        <div v-if="showDays.sunday" class="day">
          <h2 v-if="!isAdmin">SUNDAY</h2>
          <AdminLineupTimeline v-if="isAdmin" :events="getSundayEvents" :all-events="events" :date="REUNION_FESTIVAL.sundayDate" day="SUNDAY" :schedule="REUNION_FESTIVAL.schedule" :source="lineupSource" />
          <lineup-day v-else :events="getSundayEvents" :loading="loading" class="setinfo" />
        </div>

        <div v-if="showDays.monday" class="day">
          <h2 v-if="!isAdmin">MONDAY</h2>
          <AdminLineupTimeline v-if="isAdmin" :events="getMondayEvents" :all-events="events" :date="REUNION_FESTIVAL.mondayDate" day="MONDAY" :schedule="REUNION_FESTIVAL.schedule" :source="lineupSource" />
          <lineup-day v-else :events="getMondayEvents" :loading="loading" class="setinfo" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { reunion_db } from '@/firebase'
import LineupDay from '@/components/CalendarModule.vue'
import reunion_emblem from '@/assets/images/reunion_emblem_white.png'
import { logEvent } from 'firebase/analytics'
import { reunion_analytics } from '@/firebase'
import { useLineupState } from '@/composables/useLineupState'
import { REUNION_FESTIVAL } from '@/config/festivalConfig.js'
import { useHead } from '@vueuse/head'
import { useReunionAdmin } from '@/composables/useReunionAdmin'
import AdminLineupTimeline from '@/components/AdminLineupTimeline.vue'

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
const { year, month, day, endDay } = REUNION_FESTIVAL

// Database and collections the shared lineup editor reads and writes for Reunion
const lineupSource = {
  db: reunion_db,
  participantsCollection: REUNION_FESTIVAL.participantsCollection,
  openDecksCollection: REUNION_FESTIVAL.collections.openDecks,
}
const monthName = months[month - 1]
const dateRange = `${monthName} ${day}–${endDay}, ${year}`

useHead({
  title: `Reunion Festival ${year} — Full Lineup | Festivall`,
  meta: [
    { name: 'description', content: `See the full artist lineup for Reunion Festival ${year} — ${dateRange} near Saskatoon, SK. Browse sets by day and build your personal schedule.` },
    { property: 'og:title', content: `Reunion Festival ${year} — Full Lineup` },
    { property: 'og:description', content: `Full artist lineup for Reunion ${year}. Browse by day, star your favourites, and plan your festival weekend near Saskatoon.` },
    { property: 'og:image', content: 'https://festivall.ca/reunion_2026_preview.png' },
    { property: 'og:url', content: 'https://festivall.ca/reunionlineup' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
    { name: 'twitter:title', content: `Reunion Festival ${year} — Full Lineup` },
    { name: 'twitter:description', content: `Full artist lineup for Reunion ${year}. Browse by day and plan your festival weekend near Saskatoon.` },
    { name: 'twitter:image', content: 'https://festivall.ca/reunion_preview.png' },
  ]
})

const { isStarred, updateCurrentAct } = useLineupState()
const { isAdmin } = useReunionAdmin()

const showAllActs = ref(false)  // admin toggle: all vs signed-only

// Reactive state
const loading = ref(false)
const events = ref([])

const showDays = reactive({
  friday: false,
  saturday: false,
  sunday: false,
  monday: false
})

// Fetch events from Firestore
const fetchEvents = async (signedOnly = true) => {
  loading.value = true
  try {
    const col = collection(reunion_db, REUNION_FESTIVAL.collections.participants)
    const q = signedOnly
      ? query(col, where('contract.signed', '==', true))
      : query(col)
    const snapshot = await getDocs(q)
    events.value = snapshot.docs.map((docSnap) => {
      const data = docSnap.data()
      const roles = data.roles || {}
      const appData = (data.application && data.application.data) || {}

      return {
        id: docSnap.id,
        ...data,
        act_name: roles.act_name || data.act_name || '',
        workshop_title: appData.workshop_title || data.workshop_title || '',
        is_workshop: !!(appData.workshop_title || data.workshop_title) && !(roles.act_name || data.act_name),
        mix_track_url: appData.mix_track_url || data.mix_track_url || '',
        social_url: appData.social_url || data.social_url || '',
        genre: appData.genre || data.genre || '',
        act_description: appData.act_description || data.act_description || '',
        workshop_description: appData.workshop_description || data.workshop_description || '',
        set_types: Array.isArray(data.set_types) ? data.set_types : [],
        settimes: Array.isArray(data.settimes)
          ? data.settimes.map((t) => {
              if (t && typeof t.toDate === 'function') return t.toDate().toISOString()
              if (typeof t === 'string') return t.replace(/^"|"$/g, '')
              return t
            })
          : []
      }
    })

    // Log the fetched events to verify the data
    console.log('Fetched Events:', events.value)

    // Sort events by the earliest settime
    events.value.sort((a, b) => {
      const earliestA = a.settimes.length > 0 ? new Date(a.settimes[0]) : new Date(0)
      const earliestB = b.settimes.length > 0 ? new Date(b.settimes[0]) : new Date(0)
      return earliestA - earliestB
    })
  } catch (error) {
    console.error('Error fetching events:', error)
  } finally {
    loading.value = false
  }
}

// Filter events by day
const getEventsByDay = (targetDate) => {
  const targetDay = new Date(targetDate)

  return events.value
    .map((event) => {
      const filteredIndices = []
      const filteredSettimes = event.settimes.filter((settime, index) => {
        const date = new Date(settime)

        // Create time boundaries for this "festival day" (8 AM to 5 AM next day)
        const { gridStartHour, gridEndHour } = REUNION_FESTIVAL.schedule
        const dayStart = new Date(targetDay)
        dayStart.setHours(gridStartHour, 0, 0, 0)

        const dayEnd = new Date(targetDay)
        dayEnd.setDate(dayEnd.getDate() + 1)
        dayEnd.setHours(gridEndHour - 24, 0, 0, 0)

        const isInDay = date >= dayStart && date < dayEnd
        if (isInDay) filteredIndices.push(index)
        return isInDay
      })

      if (filteredSettimes.length === 0) return null

      // Filter set_durations and set_types to match filtered settimes
      const filteredDurations = Array.isArray(event.set_durations)
        ? filteredIndices.map(i => event.set_durations[i] || 60)
        : filteredSettimes.map(() => 60)
      
      const filteredTypes = Array.isArray(event.set_types)
        ? filteredIndices.map(i => event.set_types[i] || 'act')
        : filteredSettimes.map(() => 'act')

      return {
        ...event,
        settimes: filteredSettimes,
        set_durations: filteredDurations,
        set_types: filteredTypes
      }
    })
    .filter(Boolean)
    .sort((a, b) => {
      const earliestA = a.settimes.length > 0 ? new Date(a.settimes[0]) : new Date(0)
      const earliestB = b.settimes.length > 0 ? new Date(b.settimes[0]) : new Date(0)
      return earliestA - earliestB
    })
}

const getFridayEvents = computed(() => getEventsByDay(REUNION_FESTIVAL.fridayDate))
const getSaturdayEvents = computed(() => getEventsByDay(REUNION_FESTIVAL.saturdayDate))
const getSundayEvents = computed(() => getEventsByDay(REUNION_FESTIVAL.sundayDate))
const getMondayEvents = computed(() => getEventsByDay(REUNION_FESTIVAL.mondayDate))

// ── My Schedule ───────────────────────────────────────────────────────────────
const myScheduleOpen = ref(false)

const starredEvents = computed(() => {
  const slots = []
  for (const event of events.value) {
    for (const settime of event.settimes) {
      const key = `${event.id}::${settime}`
      if (isStarred(key)) {
        slots.push({ ...event, settimes: [settime] })
      }
    }
  }
  return slots.sort((a, b) => new Date(a.settimes[0]).getTime() - new Date(b.settimes[0]).getTime())
})

// Toggle day visibility
const toggleDay = (day) => {
  showDays[day] = !showDays[day]
  // Track day toggle interaction
  logEvent(reunion_analytics, 'select_content', {
    content_type: 'lineup_day',
    item_id: day,
    content_name: `${day} lineup`
  })
}

// ── Now-playing interval ─────────────────────────────────────────────────────
let nowPlayingInterval = null

// Fetch events on component mount
onMounted(() => {
  // Track page view
  logEvent(reunion_analytics, 'page_view', {
    page_title: 'Reunion Lineup',
    page_location: window.location.href
  })

  fetchEvents(!showAllActs.value).then(() => {
    updateCurrentAct(events.value)
    nowPlayingInterval = setInterval(() => updateCurrentAct(events.value), 60_000)
  })
})

watch(showAllActs, (val) => {
  fetchEvents(!val)
})

onUnmounted(() => {
  clearInterval(nowPlayingInterval)
})
</script>

<style scoped>
.basic {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}
.days {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
}

@media (min-width: 860px) {
  .days {
    flex-direction: row;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 1rem;
  }
  .day {
    flex: 1;
    min-width: 380px;
    width: auto;
    margin-bottom: 0;
  }
}

.day {
  width: 100%;
  padding: 0.5rem;
  margin-bottom: 1rem;
  background-color: var(--reunion-light-gray);
  border: 1px solid var(--reunion-frog-green);
  border-radius: 10px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

h2 {
  color: var(--reunion-frog-green);
  text-align: center;
  font-weight: bold;
  margin: 0;
  padding: 0;
}

p {
  font-weight: bold;
}

.toggle-buttons {
  display: flex;
  justify-content: center;
  margin-bottom: 1rem;
}

.toggle-buttons button {
  margin: 0 0.5rem;
  padding: 0.5rem 1rem;
  background-color: var(--reunion-frog-green);
  color: white;
  border: none;
  border-radius: 5px;
  cursor: pointer;
}

.toggle-buttons button:hover {
  background-color: white;
  color: black;
}

.main-stage {
  margin-top: 1rem;
  width: 100%;
}

.reunion-emblem {
  max-width: 100%;
  height: auto;
  margin-bottom: 1rem;
}

/* ── My Schedule ─────────────────────────────────────────────────────────── */
.my-schedule {
  width: 100%;
  max-width: 800px;
  margin-bottom: 1.5rem;
  border: 1px solid var(--reunion-frog-green);
  border-radius: 10px;
  overflow: hidden;
}

.my-schedule-toggle {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.75rem 1.25rem;
  background-color: var(--reunion-light-gray);
  color: #f5c518;
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: 0.08em;
  border: none;
  cursor: pointer;
}

.my-schedule-toggle:hover {
  background-color: #2a2a2a;
}

.toggle-chevron {
  font-size: 1.2rem;
  transition: transform 0.2s;
  display: inline-block;
}

.toggle-chevron.open {
  transform: rotate(180deg);
}

.my-schedule-body {
  padding: 0.5rem 0;
  background-color: var(--reunion-light-gray);
}

.no-starred {
  padding: 1rem;
  text-align: center;
  color: #aaa;
  font-weight: normal;
  font-size: 0.9rem;
}

.admin-mode-badge {
  background: #430789;
  color: #fff;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 0.25rem 0.5rem 0.25rem 0.9rem;
  border-radius: 12px;
  margin-bottom: 0.75rem;
  letter-spacing: 0.1em;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.admin-filter-toggle {
  background: rgba(255,255,255,0.15);
  color: #fff;
  border: 1px solid rgba(255,255,255,0.4);
  border-radius: 8px;
  font-size: 0.68rem;
  font-weight: 700;
  padding: 0.15rem 0.5rem;
  cursor: pointer;
  letter-spacing: 0.08em;
  transition: background 0.15s;
}

.admin-filter-toggle.active {
  background: #f5c518;
  color: #000;
  border-color: #f5c518;
}

.admin-filter-toggle:hover {
  background: rgba(255,255,255,0.3);
}
</style>
