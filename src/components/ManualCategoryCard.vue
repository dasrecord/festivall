<template>
  <div class="budget-card">
    <div class="card-header">
      <span class="card-title">{{ title }}</span>
      <div class="card-header-right">
        <span v-if="target > 0" class="target-label" :class="grandTotal > target ? 'over-budget' : 'under-budget'">
          {{ fmtCAD(grandTotal) }} / {{ fmtCAD(target) }}
        </span>
        <span class="card-badge red">{{ fmtCAD(grandTotal) }}</span>
      </div>
    </div>

    <div
      v-for="item in items"
      :key="item.id"
      class="line-item"
    >
      <span class="line-name">{{ item.label }}</span>
      <span class="line-amount red">{{ fmtCAD(item.amount) }}</span>
      <button
        v-if="isAdmin"
        class="mini-toggle"
        :class="[item.paid === true ? 'paid' : 'pending', { armed: armedKey === `item:${item.id}` }]"
        @click="$emit('toggle-paid', item.id)"
        :title="item.paid === true ? 'Mark as unpaid' : 'Mark as paid'"
      >
        {{ armedKey === `item:${item.id}` ? 'Confirm?' : item.paid === true ? 'Paid' : 'Mark paid' }}
      </button>
      <button
        v-if="isAdmin"
        class="del-btn"
        :class="{ armed: armedKey === `del-item:${item.id}` }"
        @click="$emit('remove', item.id)"
        title="Remove"
      >{{ armedKey === `del-item:${item.id}` ? 'Delete?' : '×' }}</button>
    </div>

    <div v-if="!items.length" class="empty-row">No entries yet</div>

    <div class="subtotal-row">
      <span class="subtotal-label">{{ receipts.length ? 'Planned' : 'Subtotal' }}</span>
      <span class="subtotal-amount red">{{ fmtCAD(subtotal) }}</span>
    </div>

    <!-- Field Receipts sub-section -->
    <template v-if="receipts.length > 0">
      <div class="section-sep"></div>
      <div class="section-label">Field Receipts</div>
      <div v-for="r in receipts" :key="r.id" class="line-item" :class="{ reimb: r.reimbursement === true }">
        <span class="line-name">{{ r.volunteer_name }}</span>
        <span class="line-meta">{{ r.description }}</span>
        <a
          v-if="r.receipt_image_url || r.receipt_url"
          :href="r.receipt_image_url || r.receipt_url"
          target="_blank"
          rel="noopener noreferrer"
          class="receipt-link"
          title="View receipt"
        >&#128206;</a>
        <span class="line-amount amber">{{ fmtCAD(r.amount) }}</span>
        <button
          v-if="isAdmin"
          class="mini-toggle"
          :class="[r.paid === true ? 'paid' : 'pending', { armed: armedKey === `receipt:${r.id}` }]"
          @click="$emit('toggle-receipt-paid', r.id)"
          :title="r.paid === true ? 'Mark as unpaid' : 'Mark as paid'"
        >
          {{ armedKey === `receipt:${r.id}` ? 'Confirm?' : r.paid === true ? 'Paid' : 'Mark paid' }}
        </button>
        <button
          v-if="isAdmin || r.reimbursement === true"
          class="mini-toggle"
          :class="[r.reimbursement === true ? 'reimb-on' : 'reimb-off', { armed: armedKey === `reimb:${r.id}` }]"
          :disabled="!isAdmin"
          @click="$emit('toggle-receipt-reimbursement', r.id)"
          title="Reimbursement: repays costs already listed elsewhere, so it's excluded from Total Spent"
        >
          {{ armedKey === `reimb:${r.id}` ? 'Confirm?' : 'Reimb.' }}
        </button>
        <button
          v-if="isAdmin"
          class="del-btn"
          :class="{ armed: armedKey === `del-receipt:${r.id}` }"
          @click="$emit('remove-receipt', r.id)"
          title="Remove receipt"
        >{{ armedKey === `del-receipt:${r.id}` ? 'Delete?' : '×' }}</button>
      </div>
      <div class="subtotal-row">
        <span class="subtotal-label">Receipts</span>
        <span class="subtotal-amount amber">{{ fmtCAD(receiptSubtotal) }}</span>
      </div>
    </template>

    <div v-if="isAdmin" class="add-form">
      <input
        v-model="newLabel"
        class="input-label"
        placeholder="Description"
        @keyup.enter="submit"
      />
      <input
        v-model="newAmount"
        class="input-amount"
        placeholder="$"
        type="number"
        min="0"
        step="1"
        @keyup.enter="submit"
      />
      <button
        class="add-btn"
        :disabled="!newLabel.trim() || !newAmount || saving"
        @click="submit"
      >
        Add
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'

const props = defineProps({
  title: { type: String, required: true },
  category: { type: String, required: true },
  items: { type: Array, default: () => [] },
  receipts: { type: Array, default: () => [] },
  target: { type: Number, default: 0 },
  isAdmin: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  armedKey: { type: String, default: null }
})

const emit = defineEmits(['add', 'remove', 'remove-receipt', 'toggle-paid', 'toggle-receipt-paid', 'toggle-receipt-reimbursement'])

const newLabel = ref('')
const newAmount = ref('')

const subtotal = computed(() =>
  props.items.reduce((sum, i) => sum + Number(i.amount || 0), 0)
)

const receiptSubtotal = computed(() =>
  props.receipts
    .filter((r) => r.reimbursement !== true)
    .reduce((sum, r) => sum + Number(r.amount || 0), 0)
)

const grandTotal = computed(() => subtotal.value + receiptSubtotal.value)

const fmtCAD = (n) =>
  new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    maximumFractionDigits: 0
  }).format(Number(n) || 0)

const submit = () => {
  if (!newLabel.value.trim() || !newAmount.value) return
  emit('add', {
    category: props.category,
    label: newLabel.value.trim(),
    amount: Number(newAmount.value)
  })
  newLabel.value = ''
  newAmount.value = ''
}
</script>

<style scoped>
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

.line-item {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 2px 0;
  border-bottom: 1px solid #2e2e32;
  flex-wrap: wrap;
}

.line-name {
  flex: 1;
  font-size: 11px;
  color: #d0d0d0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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

.subtotal-row {
  display: flex;
  justify-content: space-between;
  padding: 3px 0 0;
  margin-top: 2px;
  border-top: 1px solid #444;
}

.subtotal-label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #666;
}

.subtotal-amount {
  font-size: 11px;
  font-weight: 700;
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

.mini-toggle.reimb-off {
  border-color: #444;
  color: #777;
}

.mini-toggle.reimb-on {
  border-color: rgba(120, 170, 255, 0.9);
  background: rgba(120, 170, 255, 0.12);
  color: #a8c8ff;
}

.line-item.reimb .line-amount {
  text-decoration: line-through;
  opacity: 0.6;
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

.red    { color: #ef5350; }
.amber  { color: #ffa726; }

.card-header-right {
  display: flex;
  align-items: center;
  gap: 6px;
}

.target-label {
  font-size: 9px;
  letter-spacing: 0.05em;
  white-space: nowrap;
}

.target-label.under-budget { color: #4caf50; }
.target-label.over-budget  { color: #ef5350; }

.section-sep {
  height: 1px;
  background-color: #333;
  margin: 0.4rem 0;
}

.section-label {
  font-size: 9px;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: #666;
  margin: 0.35rem 0 0.2rem;
}

.line-meta {
  font-size: 10px;
  color: #666;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 90px;
}

.receipt-link {
  font-size: 11px;
  text-decoration: none;
  flex-shrink: 0;
  opacity: 0.7;
}

.receipt-link:hover { opacity: 1; }
</style>
