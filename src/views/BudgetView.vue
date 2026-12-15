<template>
  <div class="budget-page">

    <!-- Banner -->
    <div class="banner">
      <RouterLink to="/dashboard">
        <img src="@/assets/images/festivall_emblem_white.png" alt="Festivall Logo" class="logo" />
      </RouterLink>
      <h1>BUDGET {{ budgetYear }}</h1>
      <span class="year-switch">
        <a
          v-for="y in budgetYears"
          :key="y"
          :href="`?year=${y}`"
          :class="{ active: y === budgetYear }"
        >{{ y }}</a>
      </span>
      <RouterLink to="/dashboard" class="back-link">← Dashboard</RouterLink>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="state-row">Loading…</div>

    <template v-if="!loading">
      <!-- Summary Strip -->
      <div class="summary-strip">
        <div class="summary-cell">
          <span class="summary-label">Revenue</span>
          <span class="summary-amount green">{{ fmtCAD(totalRevenue) }}</span>
          <span class="summary-sub">Pending: {{ fmtCAD(pendingRevenue) }}</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">Total Spent</span>
          <span class="summary-amount red">{{ fmtCAD(totalSpent) }}</span>
          <span class="summary-sub">Paid + unpaid; meal tickets excluded</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">Net</span>
          <span class="summary-amount" :class="net >= 0 ? 'green' : 'red'">{{ fmtCAD(net) }}</span>
          <span class="summary-sub">If pending paid: {{ fmtCAD(net + pendingRevenue) }}</span>
        </div>
        <div class="summary-cell">
          <span class="summary-label">Still Owed</span>
          <span class="summary-amount amber">{{ fmtCAD(stillOwed) }}</span>
          <span class="summary-sub">Incl. {{ fmtCAD(recoupableTotal) }} advances</span>
        </div>
      </div>

      <div class="budget-grid">
        <!-- Founder paybacks -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title">Founder Paybacks</span>
            <span class="card-badge amber">{{ fmtCAD(paybackGrandTotal) }}</span>
          </div>
          <div class="repay-note">
            Owed back before any founder distribution.
            <template v-if="!isPaybackEditor">Read-only.</template>
          </div>

          <div class="line-item payback-row payback-head">
            <span class="line-name">Year</span>
            <span v-for="f in FOUNDER_PAYBACKS.founders" :key="f.key" class="payback-amt">{{ f.label }}</span>
            <span class="payback-actions"></span>
          </div>
          <div v-for="row in paybackRows" :key="row.id" class="line-item payback-row">
            <span class="line-name" :title="row.note || ''">{{ row.year }}<span v-if="row.note" class="line-meta"> · {{ row.note }}</span></span>
            <span v-for="f in FOUNDER_PAYBACKS.founders" :key="f.key" class="payback-amt">{{ row[f.key] ? fmtCAD2(row[f.key]) : '—' }}</span>
            <span class="payback-actions">
              <template v-if="isPaybackEditor">
                <button class="del-btn" title="Edit" @click="editPayback(row)">✎</button>
                <button
                  class="del-btn"
                  :class="{ armed: armedKey === `del-payback:${row.id}` }"
                  title="Remove"
                  @click="removePayback(row.id)"
                >{{ armedKey === `del-payback:${row.id}` ? 'Delete?' : '×' }}</button>
              </template>
            </span>
          </div>
          <div v-if="!paybackRows.length" class="empty-row">No ledger entries yet</div>
          <div class="line-item payback-row payback-total">
            <span class="line-name">Total</span>
            <span v-for="f in FOUNDER_PAYBACKS.founders" :key="f.key" class="payback-amt amber">{{ fmtCAD2(paybackTotals[f.key]) }}</span>
            <span class="payback-actions"></span>
          </div>

          <template v-if="liveFounderOwedTotal > 0">
            <div class="section-label">{{ budgetYear }} still owed to founders (live, unpaid receipts &amp; advances)</div>
            <div class="line-item payback-row">
              <span class="line-name">{{ budgetYear }}</span>
              <span v-for="f in FOUNDER_PAYBACKS.founders" :key="f.key" class="payback-amt">{{ fmtCAD2(liveFounderOwed[f.key]) }}</span>
              <span class="payback-actions">
                <button
                  v-if="isPaybackEditor"
                  class="mini-toggle"
                  :class="{ armed: armedKey === 'record-live' }"
                  title="Save these amounts as this year's ledger row"
                  @click="recordLiveOwed"
                >{{ armedKey === 'record-live' ? 'Confirm?' : 'Record' }}</button>
              </span>
            </div>
          </template>

          <div v-if="isPaybackEditor" class="add-form">
            <input v-model="paybackForm.year" class="input-amount" placeholder="Year" type="number" />
            <input
              v-for="f in FOUNDER_PAYBACKS.founders"
              :key="f.key"
              v-model="paybackForm[f.key]"
              class="input-amount"
              :placeholder="f.label"
              type="number"
              min="0"
              step="0.01"
            />
            <input v-model="paybackForm.note" class="input-label" placeholder="Note" />
            <button class="add-btn" :disabled="!paybackForm.year || saving" @click="savePayback">Save</button>
          </div>
        </div>

        <!-- Working budget plan -->
        <div v-if="budgetPlan.length" class="budget-card">
          <div class="card-header">
            <span class="card-title">{{ budgetYear }} Working Budget</span>
            <span class="card-badge red">{{ fmtCAD(planLow + paybackGrandTotal) }}–{{ fmtCAD(planHigh + paybackGrandTotal) }}</span>
          </div>
          <div class="repay-note">Planning allowances, not quotes or approved spend.</div>
          <div v-for="p in budgetPlan" :key="p.area" class="line-item">
            <span class="line-name">{{ p.area }}</span>
            <span class="line-amount">{{ fmtCAD(p.low) }}–{{ fmtCAD(p.high) }}</span>
          </div>
          <div class="line-item">
            <span class="line-name">Operating envelope</span>
            <span class="line-amount red">{{ fmtCAD(planLow) }}–{{ fmtCAD(planHigh) }}</span>
          </div>
          <div class="line-item">
            <span class="line-name">Founder paybacks outstanding</span>
            <span class="line-amount amber">{{ fmtCAD(paybackGrandTotal) }}</span>
          </div>
          <div class="line-item">
            <span class="line-name"><strong>Operating + paybacks</strong></span>
            <span class="line-amount red">{{ fmtCAD(planLow + paybackGrandTotal) }}–{{ fmtCAD(planHigh + paybackGrandTotal) }}</span>
          </div>
          <div class="line-item">
            <span class="line-name">Weekend tickets to cover (at {{ fmtCAD(REUNION_FESTIVAL.pricing.weekendPass) }})</span>
            <span class="line-amount">{{ ticketsToCover(planLow + paybackGrandTotal) }}–{{ ticketsToCover(planHigh + paybackGrandTotal) }}</span>
          </div>
        </div>
      </div>

      <!-- Budget Grid -->
      <div class="budget-grid">

        <!-- Revenue card -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title">Revenue</span>
            <span class="card-badge green">{{ fmtCAD(totalRevenue) }}</span>
          </div>

          <div class="section-label">Paid</div>
          <div v-for="p in paidParticipants" :key="p.id" class="line-item">
            <span class="line-name">{{ p.contact?.fullname || p.id }}</span>
            <span class="line-meta">{{ p.order?.ticket_type }} · {{ p.order?.payment_type }}</span>
            <span class="line-amount green">{{ fmtCAD(p.order?.fiat_total_price_cad) }}</span>
          </div>
          <div v-if="!paidParticipants.length" class="empty-row">No paid participants yet</div>

          <div class="section-sep"></div>

          <div class="section-label">Unpaid / Pending</div>
          <div v-for="p in unpaidParticipants" :key="p.id" class="line-item muted">
            <span class="line-name">{{ p.contact?.fullname || p.id }}</span>
            <span class="line-meta">{{ p.order?.ticket_type }} · {{ p.order?.payment_type }}</span>
            <span class="line-amount muted">{{ fmtCAD(p.order?.fiat_total_price_cad) }}</span>
          </div>
          <div v-if="!unpaidParticipants.length" class="empty-row">None</div>

          <div class="section-sep"></div>

          <div class="section-label">Other Revenue</div>
          <div v-for="r in otherRevenueItems" :key="r.id" class="line-item">
            <span class="line-name">{{ r.label }}</span>
            <span class="line-amount green">{{ fmtCAD(r.amount) }}</span>
            <button
              v-if="isAdmin"
              class="del-btn"
              :class="{ armed: armedKey === `del-revenue:${r.id}` }"
              @click="removeOtherRevenue(r.id)"
              title="Remove"
            >{{ armedKey === `del-revenue:${r.id}` ? 'Delete?' : '×' }}</button>
          </div>
          <div v-if="!otherRevenueItems.length" class="empty-row">No entries yet</div>

          <div v-if="isAdmin" class="add-form">
            <input
              v-model="newRevenueLabel"
              class="input-label"
              placeholder="Description (e.g. vendor fee)"
              @keyup.enter="submitOtherRevenue"
            />
            <input
              v-model="newRevenueAmount"
              class="input-amount"
              placeholder="$"
              type="number"
              min="0"
              step="1"
              @keyup.enter="submitOtherRevenue"
            />
            <button
              class="add-btn"
              :disabled="!newRevenueLabel.trim() || !newRevenueAmount || saving"
              @click="submitOtherRevenue"
            >
              Add
            </button>
          </div>
        </div>

        <!-- Meal Tickets card -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title" title="Food receipts carry the real cost; this is not added to Total Spent">Meal Tickets (info)</span>
            <span class="card-badge amber">{{ fmtCAD(mealTicketCost) }}</span>
          </div>
          <div class="section-label">Redeemed — {{ mealTicketsRedeemed }} × $15</div>
          <div v-for="p in participantsWithMeals" :key="p.id" class="line-item">
            <span class="line-name">{{ p.contact?.fullname || p.id }}</span>
            <span class="line-meta">{{ p.mealsRedeemed }} of {{ (p.order?.meal_packages || 0) * 2 }} tickets</span>
            <span class="line-amount amber">{{ fmtCAD(p.mealsRedeemed * 15) }}</span>
          </div>
          <div v-if="!participantsWithMeals.length" class="empty-row">No meals redeemed yet</div>
        </div>

        <!-- Artists card -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title">Artists</span>
            <span class="card-badge red">
              {{ fmtCAD(artistsSpent) }}
              <span v-if="artistsNonCAD.length" class="non-cad-note">+{{ artistsNonCAD.length }} non-CAD</span>
            </span>
          </div>

          <div class="section-label">Monetary</div>
          <div v-for="a in artistsMonetary" :key="a.id" class="line-item">
            <span class="line-name">{{ a.roles?.act_name || a.contact?.fullname }}</span>
            <div class="line-right">
              <span class="line-amount red">{{ fmtAmount(a.parsedAmount, a.parsedCurrency) }}</span>
              <button
                v-if="isAdmin"
                class="mini-toggle"
                :class="[getCompPaid(a.application?.data) ? 'paid' : 'pending', { armed: armedKey === `comp:${a.id}` }]"
                @click="toggleCompensationPaid(a.id)"
                :title="getCompPaid(a.application?.data) ? 'Mark as unpaid' : 'Mark as paid'"
              >
                {{ armedKey === `comp:${a.id}` ? 'Confirm?' : getCompPaid(a.application?.data) ? 'Paid' : 'Mark paid' }}
              </button>
              <span v-if="advancesByArtist[a.id_code]" class="advance-tag" :title="`${fmtCAD(advancesByArtist[a.id_code])} advanced`">adv. −{{ fmtCAD(advancesByArtist[a.id_code]) }}</span>
              <span v-if="getAddons(a.application?.data?.rates).tent" class="addon-tag" title="Tent">Tent</span>
              <span v-if="getAddons(a.application?.data?.rates).sleeping_bag" class="addon-tag" title="Sleeping Bag">SB</span>
              <span v-if="getAddons(a.application?.data?.rates).airport_pickup" class="addon-tag" title="Airport Pickup">&#x2191;YXE</span>
              <span v-if="getAddons(a.application?.data?.rates).airport_dropoff" class="addon-tag" title="Airport Dropoff">&#x2193;YXE</span>
            </div>
          </div>
          <div v-if="!artistsMonetary.length" class="empty-row">None set</div>

          <div class="section-sep"></div>

          <div class="section-label">Non-Monetary</div>
          <div v-for="a in artistsNonMonetary" :key="a.id" class="line-item">
            <span class="line-name">{{ a.roles?.act_name || a.contact?.fullname }}</span>
            <span class="line-meta inkind">{{ getNonMonetary(a.application?.data?.rates) }}</span>
          </div>
          <div v-if="!artistsNonMonetary.length" class="empty-row">None set</div>
        </div>

        <!-- Staff card -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title">Staff</span>
            <span class="card-badge red">
              {{ fmtCAD(staffSpent) }}
              <span v-if="staffNonCAD.length" class="non-cad-note">+{{ staffNonCAD.length }} non-CAD</span>
            </span>
          </div>

          <div class="section-label">Monetary</div>
          <div v-for="s in staffMonetary" :key="s.id" class="line-item">
            <span class="line-name">{{ s.contact?.fullname || s.id }}</span>
            <span class="line-meta">{{ s.roles?.volunteer_type }}</span>
            <div class="line-right">
              <span class="line-amount red">{{ fmtAmount(s.parsedAmount, s.parsedCurrency) }}</span>
              <button
                v-if="isAdmin"
                class="mini-toggle"
                :class="[getCompPaid(s.application?.data) ? 'paid' : 'pending', { armed: armedKey === `comp:${s.id}` }]"
                @click="toggleCompensationPaid(s.id)"
                :title="getCompPaid(s.application?.data) ? 'Mark as unpaid' : 'Mark as paid'"
              >
                {{ armedKey === `comp:${s.id}` ? 'Confirm?' : getCompPaid(s.application?.data) ? 'Paid' : 'Mark paid' }}
              </button>
              <span v-if="getAddons(s.application?.data?.rates).tent" class="addon-tag" title="Tent">Tent</span>
              <span v-if="getAddons(s.application?.data?.rates).sleeping_bag" class="addon-tag" title="Sleeping Bag">SB</span>
              <span v-if="getAddons(s.application?.data?.rates).airport_pickup" class="addon-tag" title="Airport Pickup">&#x2191;YXE</span>
              <span v-if="getAddons(s.application?.data?.rates).airport_dropoff" class="addon-tag" title="Airport Dropoff">&#x2193;YXE</span>
            </div>
          </div>
          <div v-if="!staffMonetary.length" class="empty-row">None set</div>

          <div class="section-sep"></div>

          <div class="section-label">Non-Monetary</div>
          <div v-for="s in staffNonMonetary" :key="s.id" class="line-item">
            <span class="line-name">{{ s.contact?.fullname || s.id }}</span>
            <span class="line-meta">{{ s.roles?.volunteer_type }}</span>
            <span class="line-meta inkind">{{ getNonMonetary(s.application?.data?.rates) }}</span>
          </div>
          <div v-if="!staffNonMonetary.length" class="empty-row">None set</div>
        </div>

        <!-- Recoupable Advances -->
        <div class="budget-card">
          <div class="card-header">
            <span class="card-title">Recoupable Advances</span>
            <span class="card-badge amber">{{ fmtCAD(recoupableTotal) }}</span>
          </div>
          <div class="repay-note">⟳ Repaid first from ticket revenue</div>

          <template v-for="person in recoupableByPerson" :key="person.name">
            <div class="section-label">{{ person.name }} &mdash; {{ fmtCAD(person.total) }}</div>
            <div v-for="r in person.items" :key="r.id" class="line-item">
              <div style="flex:1;min-width:0;">
                <span class="line-name">{{ r.description }}</span>
                <span v-if="r.artist_name" class="line-meta" style="display:block;">for {{ r.artist_name }}</span>
              </div>
              <a
                v-if="r.receipt_image_url || r.receipt_url"
                :href="r.receipt_image_url || r.receipt_url"
                target="_blank"
                rel="noopener noreferrer"
                class="recoup-link"
                title="View receipt"
              >&#128206;</a>
              <span class="line-amount amber">{{ fmtCAD(r.amount) }}</span>
              <button
                v-if="isAdmin"
                class="mini-toggle"
                :class="[r.paid === true ? 'paid' : 'pending', { armed: armedKey === `receipt:${r.id}` }]"
                @click="toggleReceiptPaid(r.id)"
                :title="r.paid === true ? 'Mark as unpaid' : 'Mark as paid'"
              >
                {{ armedKey === `receipt:${r.id}` ? 'Confirm?' : r.paid === true ? 'Paid' : 'Mark paid' }}
              </button>
            </div>
          </template>

          <div v-if="!recoupableItems.length" class="empty-row">No advances recorded yet</div>

          <div v-if="recoupableByPerson.length > 1" class="recoup-total-row">
            <span class="recoup-total-label">Total outstanding</span>
            <span class="line-amount amber">{{ fmtCAD(recoupableTotal) }}</span>
          </div>
        </div>

        <!-- Infrastructure -->
        <ManualCategoryCard
          title="Infrastructure"
          category="infrastructure"
          :items="itemsByCategory('infrastructure')"
          :receipts="receiptsByCategory('infrastructure')"
          :target="BUDGET_TARGETS.infrastructure"
          :is-admin="isAdmin"
          :armed-key="armedKey"
          @toggle-receipt-reimbursement="toggleReceiptReimbursement"
          :saving="saving"
          @add="addItem"
          @remove="removeItem"
          @remove-receipt="removeReceipt"
          @toggle-paid="toggleItemPaid"
          @toggle-receipt-paid="toggleReceiptPaid"
        />

        <!-- Marketing -->
        <ManualCategoryCard
          title="Marketing"
          category="marketing"
          :items="itemsByCategory('marketing')"
          :receipts="receiptsByCategory('marketing')"
          :target="BUDGET_TARGETS.marketing"
          :is-admin="isAdmin"
          :armed-key="armedKey"
          @toggle-receipt-reimbursement="toggleReceiptReimbursement"
          :saving="saving"
          @add="addItem"
          @remove="removeItem"
          @remove-receipt="removeReceipt"
          @toggle-paid="toggleItemPaid"
          @toggle-receipt-paid="toggleReceiptPaid"
        />

        <!-- Food -->
        <ManualCategoryCard
          title="Food"
          category="food"
          :items="itemsByCategory('food')"
          :receipts="receiptsByCategory('food')"
          :target="BUDGET_TARGETS.food"
          :is-admin="isAdmin"
          :armed-key="armedKey"
          @toggle-receipt-reimbursement="toggleReceiptReimbursement"
          :saving="saving"
          @add="addItem"
          @remove="removeItem"
          @remove-receipt="removeReceipt"
          @toggle-paid="toggleItemPaid"
          @toggle-receipt-paid="toggleReceiptPaid"
        />

        <!-- Miscellaneous -->
        <ManualCategoryCard
          title="Miscellaneous"
          category="miscellaneous"
          :items="itemsByCategory('miscellaneous')"
          :receipts="receiptsByCategory('miscellaneous')"
          :target="BUDGET_TARGETS.miscellaneous"
          :is-admin="isAdmin"
          :armed-key="armedKey"
          @toggle-receipt-reimbursement="toggleReceiptReimbursement"
          :saving="saving"
          @add="addItem"
          @remove="removeItem"
          @remove-receipt="removeReceipt"
          @toggle-paid="toggleItemPaid"
          @toggle-receipt-paid="toggleReceiptPaid"
        />

      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { reunion_db } from '@/firebase'
import {
  collection,
  getDocs,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc
} from 'firebase/firestore'
import ManualCategoryCard from '@/components/ManualCategoryCard.vue'
import { BUDGET_PLANS, BUDGET_TARGETS, FOUNDER_PAYBACKS, REUNION_FESTIVAL } from '@/config/festivalConfig'
import { useReunionAdmin } from '@/composables/useReunionAdmin'

// ── Year ──────────────────────────────────────────────────────────────────────
const route = useRoute()
const budgetYears = [REUNION_FESTIVAL.year - 1, REUNION_FESTIVAL.year]
const budgetYear = budgetYears.includes(Number(route.query.year)) ? Number(route.query.year) : REUNION_FESTIVAL.year
const cols = {
  participants: `participants_${budgetYear}`,
  budget: `budget_${budgetYear}`,
  receipts: `receipts_${budgetYear}`,
  otherRevenue: `other_revenue_${budgetYear}`
}

// ── Auth ──────────────────────────────────────────────────────────────────────
const isAdmin = ref(false)
let authCheckHandler = null

const checkAuth = () => {
  authCheckHandler = () => {
    isAdmin.value = !!localStorage.getItem('user')
  }
  authCheckHandler()
  window.addEventListener('storage', authCheckHandler)
}

// ── State ─────────────────────────────────────────────────────────────────────
const loading = ref(true)
const saving = ref(false)
const participants = ref([])
const budgetItems = ref([])
const receiptItems = ref([])
const otherRevenueItems = ref([])
const newRevenueLabel = ref('')
const newRevenueAmount = ref('')
let unsubscribeBudget = null
let unsubscribeReceipts = null
let unsubscribeOtherRevenue = null

// ── Participant derived data ──────────────────────────────────────────────────
const paidParticipants = computed(() =>
  participants.value.filter(
    (p) => p.order?.paid === true && Number(p.order?.fiat_total_price_cad || 0) > 0
  )
)

const unpaidParticipants = computed(() =>
  participants.value.filter(
    (p) =>
      !p.order?.paid &&
      Number(p.order?.fiat_total_price_cad || 0) > 0 &&
      p.order?.payment_type !== 'inkind'
  )
)

const participantsWithMeals = computed(() =>
  participants.value
    .map((p) => ({
      ...p,
      mealsRedeemed: p.order?.meal_redemption_history?.length || 0
    }))
    .filter((p) => p.mealsRedeemed > 0)
)

const mealTicketsRedeemed = computed(() =>
  participantsWithMeals.value.reduce((sum, p) => sum + p.mealsRedeemed, 0)
)

const mealTicketCost = computed(() => mealTicketsRedeemed.value * 15)

const totalRevenue = computed(() =>
  paidParticipants.value.reduce(
    (sum, p) => sum + Number(p.order?.fiat_total_price_cad || 0),
    0
  ) + otherRevenueTotal.value
)

const otherRevenueTotal = computed(() =>
  otherRevenueItems.value.reduce((sum, r) => sum + Number(r.amount || 0), 0)
)

// ── Compensation helpers ──────────────────────────────────────────────────────
const parseAmountFromString = (str) => {
  if (!str) return null
  const match = String(str).match(/\$?\s*([\d,]+(?:\.\d{1,2})?)/)
  if (!match) return null
  return parseFloat(match[1].replace(/,/g, ''))
}

const parseAmount = (rates) => {
  if (!rates) return null
  if (typeof rates === 'object') return rates.monetary_amount > 0 ? rates.monetary_amount : null
  return parseAmountFromString(rates)
}

const parseCurrency = (rates) => {
  if (!rates) return 'CAD'
  if (typeof rates === 'object') return rates.monetary_currency || 'CAD'
  return 'CAD'
}

const isMonetary = (rates) => parseAmount(rates) !== null

const getNonMonetary = (rates) => {
  if (!rates) return null
  if (typeof rates === 'object') return rates.non_monetary || null
  if (typeof rates === 'string') return rates
  return null
}

const getAddons = (rates) => {
  if (!rates || typeof rates !== 'object') return {}
  return rates.addons || {}
}

// Legacy free-text rates are strings, so their paid flag lives beside them in rates_paid.
const getCompPaid = (data) => {
  const rates = data?.rates
  if (rates && typeof rates === 'object') return rates.paid === true
  return data?.rates_paid === true
}

const fmtAmount = (amount, currency) => {
  if (!amount) return ''
  if (currency === 'BTC') return `${amount} BTC`
  if (currency === 'JPY') return `\xa5${Number(amount).toLocaleString('en-CA', { maximumFractionDigits: 0 })} JPY`
  if (currency === 'EUR') return `\u20ac${Number(amount).toLocaleString('en-CA', { maximumFractionDigits: 2 })} EUR`
  if (currency === 'GBP') return `\xa3${Number(amount).toLocaleString('en-CA', { maximumFractionDigits: 2 })} GBP`
  if (currency === 'USD') return `$${Number(amount).toLocaleString('en-CA', { maximumFractionDigits: 2 })} USD`
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(amount)
}

// ── Artists ───────────────────────────────────────────────────────────────────
// Deduplicate participants for compensation lists
const compensatedParticipants = computed(() => {
  // Only those with a compensation/rates field
  return participants.value.filter((p) => p.application?.data?.rates)
})

// Prioritize: Artist > Staff (Volunteer), Monetary > Non-Monetary
const uniqueCompensated = computed(() => {
  const seen = new Set()
  const result = []
  // First, add all compensated Artists
  compensatedParticipants.value.forEach((p) => {
    if ((p.roles?.applicant_types || []).includes('Artist') && !seen.has(p.id)) {
      result.push(p)
      seen.add(p.id)
    }
  })
  // Then, add compensated Volunteers not already added
  compensatedParticipants.value.forEach((p) => {
    if ((p.roles?.applicant_types || []).includes('Volunteer') && !seen.has(p.id)) {
      result.push(p)
      seen.add(p.id)
    }
  })
  return result
})

const artistsMonetary = computed(() =>
  uniqueCompensated.value
    .filter((a) => (a.roles?.applicant_types || []).includes('Artist') && isMonetary(a.application?.data?.rates))
    .map((a) => ({ ...a, parsedAmount: parseAmount(a.application.data.rates), parsedCurrency: parseCurrency(a.application.data.rates) }))
)

const artistsNonMonetary = computed(() =>
  uniqueCompensated.value
    .filter((a) => (a.roles?.applicant_types || []).includes('Artist') && !isMonetary(a.application?.data?.rates))
)

const staffMonetary = computed(() =>
  uniqueCompensated.value
    .filter((s) => (s.roles?.applicant_types || []).includes('Volunteer') && isMonetary(s.application?.data?.rates) && !(s.roles?.applicant_types || []).includes('Artist'))
    .map((s) => ({ ...s, parsedAmount: parseAmount(s.application.data.rates), parsedCurrency: parseCurrency(s.application.data.rates) }))
)

const staffNonMonetary = computed(() =>
  uniqueCompensated.value
    .filter((s) => (s.roles?.applicant_types || []).includes('Volunteer') && !isMonetary(s.application?.data?.rates) && !(s.roles?.applicant_types || []).includes('Artist'))
)

const artistMonetaryTotal = computed(() =>
  artistsMonetary.value
    .filter((a) => a.parsedCurrency === 'CAD' && !getCompPaid(a.application?.data))
    .reduce((sum, a) => sum + (a.parsedAmount || 0), 0)
)

const staffMonetaryTotal = computed(() =>
  staffMonetary.value
    .filter((s) => s.parsedCurrency === 'CAD' && !getCompPaid(s.application?.data))
    .reduce((sum, s) => sum + (s.parsedAmount || 0), 0)
)

const artistsNonCAD = computed(() => artistsMonetary.value.filter((a) => a.parsedCurrency !== 'CAD'))
const staffNonCAD = computed(() => staffMonetary.value.filter((s) => s.parsedCurrency !== 'CAD'))

// ── Manual budget items ───────────────────────────────────────────────────────
const itemsByCategory = (cat) => budgetItems.value.filter((i) => i.category === cat)

const manualTotal = computed(() =>
  budgetItems.value
    .filter((i) => i.paid !== true)
    .reduce((sum, i) => sum + Number(i.amount || 0), 0)
)

// ── Receipt items ─────────────────────────────────────────────────────────────
const receiptsByCategory = (cat) => receiptItems.value.filter((r) => r.category === cat)

const receiptTotal = computed(() =>
  receiptItems.value
    .filter((r) => r.category !== 'recoupable' && r.paid !== true)
    .reduce((sum, r) => sum + Number(r.amount || 0), 0)
)

const recoupableItems = computed(() =>
  receiptItems.value.filter((r) => r.category === 'recoupable')
)

const recoupableTotal = computed(() =>
  recoupableItems.value
    .filter((r) => r.paid !== true)
    .reduce((sum, r) => sum + Number(r.amount || 0), 0)
)

const recoupableByPerson = computed(() => {
  const map = {}
  recoupableItems.value.forEach((r) => {
    if (r.paid === true) return
    const name = r.volunteer_name || r.id_code
    if (!map[name]) map[name] = { name, items: [], total: 0 }
    map[name].items.push(r)
    map[name].total += Number(r.amount || 0)
  })
  return Object.values(map).sort((a, b) => b.total - a.total)
})

const advancesByArtist = computed(() => {
  const map = {}
  recoupableItems.value.forEach((r) => {
    if (r.artist_id_code) {
      map[r.artist_id_code] = (map[r.artist_id_code] || 0) + Number(r.amount || 0)
    }
  })
  return map
})

// ── Totals ────────────────────────────────────────────────────────────────────
const sumAmounts = (list) => list.reduce((sum, i) => sum + Number(i.amount || 0), 0)
const sumParsed = (list) => list.filter((p) => p.parsedCurrency === 'CAD').reduce((sum, p) => sum + (p.parsedAmount || 0), 0)

const artistsSpent = computed(() => sumParsed(artistsMonetary.value))
const staffSpent = computed(() => sumParsed(staffMonetary.value))

// Reimbursement receipts repay items already counted elsewhere, so they only add to what's owed.
const receiptsSpent = computed(() =>
  sumAmounts(receiptItems.value.filter((r) => r.category !== 'recoupable' && r.reimbursement !== true))
)

// Advances toward a listed artist/staff fee are part of that fee; others are extra spend.
const unlinkedAdvancesSpent = computed(() => {
  const linked = new Set([...artistsMonetary.value, ...staffMonetary.value].map((p) => p.id_code).filter(Boolean))
  return sumAmounts(recoupableItems.value.filter((r) => !linked.has(r.artist_id_code)))
})

const totalSpent = computed(() =>
  artistsSpent.value +
  staffSpent.value +
  sumAmounts(budgetItems.value) +
  receiptsSpent.value +
  unlinkedAdvancesSpent.value
)

const stillOwed = computed(() =>
  artistMonetaryTotal.value +
  staffMonetaryTotal.value +
  manualTotal.value +
  receiptTotal.value +
  recoupableTotal.value
)

const pendingRevenue = computed(() =>
  unpaidParticipants.value.reduce((sum, p) => sum + Number(p.order?.fiat_total_price_cad || 0), 0)
)

const net = computed(() => totalRevenue.value - totalSpent.value)

// ── Founder paybacks ────────────────────────────────────────────────────────────
const { currentUser } = useReunionAdmin()
const isPaybackEditor = computed(() => currentUser.value?.uid === FOUNDER_PAYBACKS.editorUid)
const paybackRows = ref([])
const paybackForm = ref({ year: '', note: '' })
let unsubscribePaybacks = null

const paybackTotals = computed(() =>
  Object.fromEntries(
    FOUNDER_PAYBACKS.founders.map((f) => [f.key, paybackRows.value.reduce((sum, r) => sum + Number(r[f.key] || 0), 0)])
  )
)
const paybackGrandTotal = computed(() => Object.values(paybackTotals.value).reduce((a, b) => a + b, 0))

const liveFounderOwed = computed(() =>
  Object.fromEntries(
    FOUNDER_PAYBACKS.founders.map((f) => [
      f.key,
      sumAmounts(receiptItems.value.filter((r) => r.paid !== true && r.volunteer_name === f.receiptName))
    ])
  )
)
const liveFounderOwedTotal = computed(() => Object.values(liveFounderOwed.value).reduce((a, b) => a + b, 0))

const savePayback = async () => {
  if (!isPaybackEditor.value || !paybackForm.value.year) return
  const year = String(paybackForm.value.year)
  const data = { year: Number(year), note: (paybackForm.value.note || '').trim(), updatedAt: serverTimestamp() }
  FOUNDER_PAYBACKS.founders.forEach((f) => { data[f.key] = Number(paybackForm.value[f.key] || 0) })
  saving.value = true
  try {
    await setDoc(doc(reunion_db, FOUNDER_PAYBACKS.collection, year), data)
    paybackForm.value = { year: '', note: '' }
  } catch (e) {
    console.error('Error saving founder payback:', e)
  } finally {
    saving.value = false
  }
}

const editPayback = (row) => {
  paybackForm.value = { ...row }
}

const removePayback = async (id) => {
  if (!isPaybackEditor.value || !confirmArmed(`del-payback:${id}`)) return
  try {
    await deleteDoc(doc(reunion_db, FOUNDER_PAYBACKS.collection, id))
  } catch (e) {
    console.error('Error deleting founder payback:', e)
  }
}

const recordLiveOwed = async () => {
  if (!isPaybackEditor.value || !confirmArmed('record-live')) return
  paybackForm.value = { year: budgetYear, note: 'From dashboard: unpaid receipts & advances', ...liveFounderOwed.value }
  await savePayback()
}

const subscribePaybacks = () => {
  unsubscribePaybacks = onSnapshot(collection(reunion_db, FOUNDER_PAYBACKS.collection), (snap) => {
    paybackRows.value = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => b.year - a.year)
  })
}

// ── Working budget plan ────────────────────────────────────────────────────────
const budgetPlan = BUDGET_PLANS[budgetYear] || []
const planLow = budgetPlan.reduce((sum, p) => sum + p.low, 0)
const planHigh = budgetPlan.reduce((sum, p) => sum + p.high, 0)
const ticketsToCover = (amount) => Math.ceil(amount / REUNION_FESTIVAL.pricing.weekendPass)

// ── Formatting ────────────────────────────────────────────────────────────────
const fmtCAD = (n) =>
  new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: 0
  }).format(Number(n) || 0)

const fmtCAD2 = (n) =>
  new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(Number(n) || 0)

// ── CRUD ──────────────────────────────────────────────────────────────────────
const addItem = async ({ category, label, amount }) => {
  if (!isAdmin.value || !label || !amount) return
  saving.value = true
  try {
    await addDoc(collection(reunion_db, cols.budget), {
      category,
      label,
      amount: Number(amount),
      paid: false,
      createdAt: serverTimestamp()
    })
  } catch (e) {
    console.error('Error adding budget item:', e)
  } finally {
    saving.value = false
  }
}

// First click arms the toggle; a second click within 4s commits it.
const armedKey = ref(null)
let armTimer = null
const confirmArmed = (key) => {
  clearTimeout(armTimer)
  if (armedKey.value === key) {
    armedKey.value = null
    return true
  }
  armedKey.value = key
  armTimer = setTimeout(() => { armedKey.value = null }, 4000)
  return false
}

const toggleItemPaid = async (id) => {
  if (!isAdmin.value || !confirmArmed(`item:${id}`)) return
  const target = budgetItems.value.find((item) => item.id === id)
  if (!target) return

  try {
    await updateDoc(doc(reunion_db, cols.budget, id), {
      paid: target.paid !== true
    })
  } catch (e) {
    console.error('Error updating budget item paid state:', e)
  }
}

const toggleReceiptPaid = async (id) => {
  if (!isAdmin.value || !confirmArmed(`receipt:${id}`)) return
  const target = receiptItems.value.find((item) => item.id === id)
  if (!target) return

  try {
    await updateDoc(doc(reunion_db, cols.receipts, id), {
      paid: target.paid !== true
    })
  } catch (e) {
    console.error('Error updating receipt paid state:', e)
  }
}

const toggleReceiptReimbursement = async (id) => {
  if (!isAdmin.value || !confirmArmed(`reimb:${id}`)) return
  const target = receiptItems.value.find((item) => item.id === id)
  if (!target) return

  try {
    await updateDoc(doc(reunion_db, cols.receipts, id), {
      reimbursement: target.reimbursement !== true
    })
  } catch (e) {
    console.error('Error updating receipt reimbursement flag:', e)
  }
}

const toggleCompensationPaid = async (participantId) => {
  if (!isAdmin.value || !confirmArmed(`comp:${participantId}`)) return
  const participant = participants.value.find((p) => p.id === participantId)
  if (!participant) return

  const rates = participant.application?.data?.rates
  const nextPaid = !getCompPaid(participant.application?.data)
  const update = rates && typeof rates === 'object'
    ? { 'application.data.rates.paid': nextPaid }
    : { 'application.data.rates_paid': nextPaid }

  try {
    await updateDoc(doc(reunion_db, cols.participants, participantId), update)
  } catch (e) {
    console.error('Error updating compensation paid state:', e)
  }
}

const removeItem = async (id) => {
  if (!isAdmin.value || !confirmArmed(`del-item:${id}`)) return
  try {
    await deleteDoc(doc(reunion_db, cols.budget, id))
  } catch (e) {
    console.error('Error deleting budget item:', e)
  }
}

const removeReceipt = async (id) => {
  if (!isAdmin.value || !confirmArmed(`del-receipt:${id}`)) return
  try {
    await deleteDoc(doc(reunion_db, cols.receipts, id))
  } catch (e) {
    console.error('Error deleting receipt:', e)
  }
}

const submitOtherRevenue = async () => {
  if (!isAdmin.value || !newRevenueLabel.value.trim() || !newRevenueAmount.value) return
  saving.value = true
  try {
    await addDoc(collection(reunion_db, cols.otherRevenue), {
      label: newRevenueLabel.value.trim(),
      amount: Number(newRevenueAmount.value),
      createdAt: serverTimestamp()
    })
    newRevenueLabel.value = ''
    newRevenueAmount.value = ''
  } catch (e) {
    console.error('Error adding other revenue item:', e)
  } finally {
    saving.value = false
  }
}

const removeOtherRevenue = async (id) => {
  if (!isAdmin.value || !confirmArmed(`del-revenue:${id}`)) return
  try {
    await deleteDoc(doc(reunion_db, cols.otherRevenue, id))
  } catch (e) {
    console.error('Error deleting other revenue item:', e)
  }
}

// ── Data loading ──────────────────────────────────────────────────────────────
const loadParticipants = async () => {
  const snap = await getDocs(collection(reunion_db, cols.participants))
  participants.value = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((p) => p.status !== 'declined')
}

const subscribeBudget = () => {
  unsubscribeBudget = onSnapshot(collection(reunion_db, cols.budget), (snap) => {
    budgetItems.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  })
}

const subscribeReceipts = () => {
  unsubscribeReceipts = onSnapshot(collection(reunion_db, cols.receipts), (snap) => {
    receiptItems.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  })
}

const subscribeOtherRevenue = () => {
  unsubscribeOtherRevenue = onSnapshot(collection(reunion_db, cols.otherRevenue), (snap) => {
    otherRevenueItems.value = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  })
}

onMounted(async () => {
  checkAuth()
  await loadParticipants()
  subscribeBudget()
  subscribeReceipts()
  subscribeOtherRevenue()
  subscribePaybacks()
  loading.value = false
})

onUnmounted(() => {
  if (unsubscribeBudget) unsubscribeBudget()
  if (unsubscribeReceipts) unsubscribeReceipts()
  if (unsubscribeOtherRevenue) unsubscribeOtherRevenue()
  if (unsubscribePaybacks) unsubscribePaybacks()
  if (authCheckHandler) window.removeEventListener('storage', authCheckHandler)
  clearTimeout(armTimer)
})
</script>

<style scoped>
/* ── Page ──────────────────────────────────────────────────────────────────── */
.budget-page {
  width: 100vw;
  min-height: 100vh;
  background-color: #1f1e22;
  color: #e0e0e0;
  font-size: 11px;
  line-height: 1.4;
  padding-bottom: 3rem;
}

/* ── Banner ──────────────────────────────────────────────────────────────────── */
.banner {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  background-color: #333;
  padding: 0.75rem 1rem;
}

.logo {
  height: 32px;
  width: auto;
}

h1 {
  font-size: 13px;
  letter-spacing: 0.12em;
  color: var(--festivall-baby-blue);
  margin: 0;
}

.back-link {
  font-size: 11px;
  color: var(--festivall-baby-blue);
  text-decoration: none;
}

.year-switch a {
  font-size: 11px;
  color: #777;
  text-decoration: none;
  margin: 0 0.35rem;
}

.year-switch a.active {
  color: var(--festivall-baby-blue);
  font-weight: 700;
}

.payback-row .payback-amt {
  width: 80px;
  text-align: right;
  font-size: 11px;
  font-weight: 600;
}

.payback-row .payback-actions {
  width: 60px;
  display: flex;
  justify-content: flex-end;
}

.payback-head .line-name,
.payback-head .payback-amt {
  font-size: 9px;
  color: #666;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}

.payback-total .line-name {
  font-weight: 700;
}

/* ── Summary strip ───────────────────────────────────────────────────────────── */
.summary-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1px;
  background-color: #2a2a2e;
  border-bottom: 1px solid #2a2a2e;
}

.summary-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.5rem 0.25rem;
  background-color: #252528;
}

.summary-label {
  font-size: 9px;
  letter-spacing: 0.1em;
  color: #666;
  text-transform: uppercase;
}

.summary-amount {
  font-size: 14px;
  font-weight: 700;
  margin-top: 1px;
}

.summary-sub {
  font-size: 9px;
  color: #666;
  margin-top: 1px;
}

/* ── Budget grid ─────────────────────────────────────────────────────────────── */
.budget-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 1px;
  padding: 1px;
  background-color: #2a2a2e;
  margin-top: 1px;
}

/* ── Budget card (used by read-only cards here; ManualCategoryCard has its own) */
.budget-card {
  background-color: #252528;
  padding: 0.6rem 0.75rem;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.4rem;
  padding-bottom: 0.35rem;
  border-bottom: 1px solid #333;
}

.card-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #ccc;
}

.card-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 3px;
}

/* ── Section helpers ─────────────────────────────────────────────────────────── */
.section-label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: #666;
  margin: 0.35rem 0 0.2rem;
}

.section-sep {
  height: 1px;
  background-color: #333;
  margin: 0.4rem 0;
}

/* ── Line items ──────────────────────────────────────────────────────────────── */
.line-item {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 2px 0;
  border-bottom: 1px solid #2e2e32;
  flex-wrap: wrap;
}

.line-item.muted {
  opacity: 0.4;
}

.line-name {
  flex: 1;
  font-size: 11px;
  color: #d0d0d0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.line-meta {
  font-size: 10px;
  color: #666;
  white-space: nowrap;
}

.line-meta.inkind {
  color: #909090;
  font-style: italic;
}

.line-amount {
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  margin-left: auto;
}

.empty-row {
  font-size: 10px;
  color: #555;
  padding: 3px 0;
  font-style: italic;
}

.add-form {
  display: flex;
  gap: 4px;
  margin-top: 0.5rem;
  padding-top: 0.4rem;
  border-top: 1px solid #333;
}

.add-form input {
  padding: 3px 6px;
  border-radius: 4px;
  border: 1px solid #444;
  background-color: #1f1e22;
  color: #e0e0e0;
  font-size: 11px;
  min-width: 0;
}

.add-form input::placeholder {
  color: #555;
}

.input-label {
  flex: 2;
}

.input-amount {
  flex: 1;
  width: 60px;
}

.add-btn {
  padding: 3px 8px;
  background-color: var(--festivall-baby-blue);
  border: none;
  border-radius: 4px;
  color: #fff;
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}

.add-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.del-btn {
  padding: 0 5px;
  background: none;
  border: none;
  color: #555;
  font-size: 13px;
  cursor: pointer;
  line-height: 1;
  flex-shrink: 0;
}

.del-btn:hover {
  color: #ff6b6b;
}

.del-btn.armed {
  color: #ff6b6b;
  font-size: 11px;
  font-weight: 600;
}

/* ── State row ───────────────────────────────────────────────────────────────── */
.state-row {
  padding: 2rem;
  font-size: 11px;
  color: #555;
  text-align: center;
}

/* ── Color tokens ────────────────────────────────────────────────────────────── */
.green  { color: #4caf50; }
.red    { color: #ef5350; }
.amber  { color: #ffa726; }
.muted  { color: #555; }

/* ── Mobile ──────────────────────────────────────────────────────────────────── */
@media (max-width: 480px) {
  .summary-strip {
    grid-template-columns: repeat(2, 1fr);
  }
  .budget-grid {
    grid-template-columns: 1fr;
  }
  .summary-amount {
    font-size: 13px;
  }
}

.line-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.25rem;
  margin-left: auto;
  flex-wrap: wrap;
}

.mini-toggle {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  color: #e6e6e6;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  padding: 3px 7px;
  line-height: 1.2;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.mini-toggle:hover {
  filter: brightness(1.08);
}

.mini-toggle.paid {
  border-color: rgba(94, 214, 122, 0.9);
  background: rgba(94, 214, 122, 0.12);
  color: #9ef0b4;
}

.mini-toggle.pending {
  border-color: rgba(255, 180, 70, 0.9);
  background: rgba(255, 180, 70, 0.12);
  color: #ffd37a;
}

.mini-toggle.armed {
  border-color: #fff;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
}

.addon-tag {
  font-size: 12px;
  opacity: 0.75;
  cursor: default;
}
.advance-tag {
  font-size: 9px;
  color: #ffa726;
  opacity: 0.85;
  white-space: nowrap;
  font-weight: 400;
}

.non-cad-note {
  display: block;
  font-size: 9px;
  font-weight: 400;
  color: #aaa;
  margin-top: 1px;
}

/* ── Recoupable Advances ─────────────────────────────────────────────────────── */
.repay-note {
  font-size: 9px;
  color: #ffa726;
  opacity: 0.85;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  margin-bottom: 0.3rem;
}

.recoup-link {
  font-size: 13px;
  text-decoration: none;
  opacity: 0.7;
  flex-shrink: 0;
}

.recoup-link:hover { opacity: 1; }

.recoup-total-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 3px 0 0;
  margin-top: 2px;
  border-top: 1px solid #444;
}

.recoup-total-label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #666;
}
</style>
