import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { currentTier } from './bash-pricing.js'

// Pending orders hold a seat while their Stripe session is live.
const RESERVATION_MINUTES = 35

// Firestore access for thebashfestivall. Every reservation writes the shared counter doc, so
// concurrent checkouts serialize and cannot both take the last seat.
export function createBashStore({ getDb }) {
  const orders = () => getDb().collection('orders')
  const counterRef = () => getDb().collection('counters').doc('tickets')

  return {
    async reserveTicket({ now, capacity, ladder, reunionIdCode, pricingFor }) {
      const db = getDb()
      const orderRef = orders().doc()
      const windowStart = now.getTime() - RESERVATION_MINUTES * 60 * 1000

      return db.runTransaction(async (tx) => {
        await tx.get(counterRef())
        const snap = await tx.get(orders().where('status', 'in', ['paid', 'pending']))
        const active = snap.docs.filter((doc) => {
          const data = doc.data()
          if (data.status === 'paid') return true
          return data.createdAt?.toMillis() >= windowStart
        })
        tx.set(counterRef(), { lastReservedAt: Timestamp.fromDate(now) }, { merge: true })

        const soldCount = active.length
        if (soldCount >= capacity) return { status: 'sold_out' }
        if (reunionIdCode && active.some((doc) => doc.get('reunionIdCode') === reunionIdCode)) {
          return { status: 'code_used' }
        }

        const tier = currentTier(ladder, { now, soldCount })
        if (!tier) return { status: 'sold_out' }

        const { baseCad, chargeCad } = pricingFor(tier)
        tx.set(orderRef, {
          status: 'pending',
          tierId: tier.id,
          tierLabel: tier.label,
          baseCad,
          chargeCad,
          reunionIdCode: reunionIdCode ?? null,
          createdAt: Timestamp.fromDate(now),
          stripeSessionId: null,
        })
        return { status: 'reserved', orderId: orderRef.id, tierLabel: tier.label, baseCad, chargeCad }
      })
    },

    async attachSession(orderId, sessionId) {
      await orders().doc(orderId).update({ stripeSessionId: sessionId })
    },

    async releaseOrder(orderId) {
      await orders().doc(orderId).update({ status: 'released', releasedAt: FieldValue.serverTimestamp() })
    },

    async markPaid(orderId, { sessionId, amountTotalCents, email }) {
      const ref = orders().doc(orderId)
      return getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const order = snap.data()
        if (order.status === 'paid') return { status: 'duplicate' }

        if (amountTotalCents !== Math.round(order.chargeCad * 100)) {
          tx.update(ref, { status: 'needs_review', stripeSessionId: sessionId, amountTotalCents })
          return { status: 'amount_mismatch' }
        }

        tx.update(ref, {
          status: 'paid',
          stripeSessionId: sessionId,
          amountTotalCents,
          email,
          paidAt: FieldValue.serverTimestamp(),
        })
        return { status: 'paid' }
      })
    },
  }
}

// Reunion 2026 ID codes live in the Reunion project. A code must exist there to get the discount.
export function createReunionCodeLookup({ getReunionDb, year = 2026 }) {
  return async (idCode) => {
    const snap = await getReunionDb().collection(`participants_${year}`).doc(idCode).get()
    return snap.exists
  }
}
