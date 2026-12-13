import { FieldValue } from 'firebase-admin/firestore'
import { REUNION_YEAR } from './reunion-pricing.js'

// Firestore access for the Reunion project. Every write that depends on existing state
// runs in a transaction so Stripe retries and concurrent webhooks cannot double-apply.
export function createStripeStore({ getDb, year = REUNION_YEAR }) {
  const participants = () => getDb().collection(`participants_${year}`)

  return {
    async getParticipant(idCode) {
      const snap = await participants().doc(idCode).get()
      return snap.exists ? snap.data() : null
    },

    async getPromo(promoId) {
      const snap = await getDb().collection('seasonal_promos').doc(promoId).get()
      return snap.exists ? snap.data() : null
    },

    async recordTicketCheckout(idCode, { sessionId, chargeCad }) {
      await participants().doc(idCode).update({
        'order.fiat_total_price_cad': chargeCad,
        'order.stripe_session_id': sessionId
      })
    },

    async recordMealCheckout(idCode, entry) {
      await participants().doc(idCode).update({
        'order.pending_meal_purchases': FieldValue.arrayUnion(entry)
      })
    },

    async markTicketPaid(idCode, session) {
      const ref = participants().doc(idCode)
      return getDb().runTransaction(async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const data = snap.data()
        const order = data.order || {}

        if (order.paid === true) {
          if (order.paid_session_id === session.id) {
            return { status: 'paid', participant: data, shouldDeliver: !order.ticket_delivered_at }
          }
          return { status: 'already_paid' }
        }
        if (order.payment_type !== 'stripe') return { status: 'wrong_payment_type' }
        if (session.currency !== 'cad' || session.amount_total !== Math.round(Number(order.fiat_total_price_cad) * 100)) {
          return { status: 'amount_mismatch' }
        }

        tx.update(ref, {
          'order.paid': true,
          'order.paid_session_id': session.id,
          'order.payment_reference': session.payment_intent || session.id,
          'order.paid_at': new Date().toISOString()
        })
        return { status: 'paid', participant: data, shouldDeliver: true }
      })
    },

    async markTicketDelivered(idCode) {
      await participants().doc(idCode).update({
        'order.ticket_delivered_at': new Date().toISOString()
      })
    },

    async markMealPaid(idCode, session) {
      const ref = participants().doc(idCode)
      return getDb().runTransaction(async tx => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const data = snap.data()
        const order = data.order || {}
        const approved = order.ad_hoc_meal_orders || []
        const pending = order.pending_meal_purchases || []

        const done = approved.find(e => e.stripe_session_id === session.id)
        if (done) return { status: 'duplicate', participant: data, entry: done, shouldNotify: !done.notified_at }

        const entry = pending.find(e => e.stripe_session_id === session.id && e.status === 'pending')
        if (!entry) return { status: 'no_pending_entry' }
        if (session.currency !== 'cad' || session.amount_total !== Math.round(Number(entry.fiat_total) * 100)) {
          return { status: 'amount_mismatch' }
        }

        const approvedEntry = {
          ...entry,
          status: 'paid',
          approved_by: 'stripe',
          approved_at: new Date().toISOString(),
          payment_reference: session.payment_intent || session.id
        }
        tx.update(ref, {
          'order.meal_tickets_remaining': (Number(order.meal_tickets_remaining) || 0) + Number(entry.meal_quantity),
          'order.pending_meal_purchases': pending.filter(e => e.stripe_session_id !== session.id),
          'order.ad_hoc_meal_orders': [...approved, approvedEntry]
        })
        return { status: 'paid', participant: data, entry: approvedEntry, shouldNotify: true }
      })
    },

    async markMealNotified(idCode, sessionId) {
      const ref = participants().doc(idCode)
      await getDb().runTransaction(async tx => {
        const snap = await tx.get(ref)
        const approved = snap.data()?.order?.ad_hoc_meal_orders || []
        const updated = approved.map(e =>
          e.stripe_session_id === sessionId ? { ...e, notified_at: new Date().toISOString() } : e
        )
        tx.update(ref, { 'order.ad_hoc_meal_orders': updated })
      })
    }
  }
}
