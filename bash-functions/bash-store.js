import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { currentTier } from './bash-pricing.js'

// Pending orders hold a seat while their Stripe session is live.
const RESERVATION_MINUTES = 35

// Firestore access for thebashfestivall. Every reservation writes the shared counter doc, so
// concurrent checkouts serialize and cannot both take the last seat.
function drinksRemaining(order) {
  return Math.max(0, (order.drinkCount ?? 0) - (order.drinksRedeemed ?? 0))
}

// Only the fields door staff and the ticket pass need. Never return buyer details here.
function doorView(order) {
  return {
    tierLabel: order.tierLabel ?? null,
    checkedIn: Boolean(order.checkedInAt),
    drinksLeft: drinksRemaining(order),
  }
}

export function createBashStore({ getDb }) {
  const orders = () => getDb().collection('orders')
  const counterRef = () => getDb().collection('counters').doc('tickets')

  return {
    async reserveTicket({ now, capacity, ladder, promoCode, promoKind, heardFrom, pricingFor }) {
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

        // Artist passes take seats but never count toward the early-bird ladder.
        if (active.length >= capacity) return { status: 'sold_out' }
        if (promoKind === 'reunion' && active.some((doc) => doc.get('promoKind') === 'reunion' && doc.get('promoCode') === promoCode)) {
          return { status: 'code_used' }
        }

        const ticketsSold = active.filter((doc) => doc.get('tierId') !== 'artist_pass').length
        const tier = currentTier(ladder, { now, soldCount: ticketsSold })
        if (!tier) return { status: 'sold_out' }

        const { baseCad, chargeCad, ticketChargeCad, drinkCount, drinkUnitChargeCad } = pricingFor(tier)
        tx.set(orderRef, {
          status: 'pending',
          tierId: tier.id,
          tierLabel: tier.label,
          baseCad,
          chargeCad,
          ticketChargeCad,
          drinkCount,
          drinkUnitChargeCad,
          promoCode: promoCode ?? null,
          promoKind: promoKind ?? null,
          heardFrom: heardFrom ?? null,
          createdAt: Timestamp.fromDate(now),
          stripeSessionId: null,
        })
        return { status: 'reserved', orderId: orderRef.id, tierLabel: tier.label, baseCad, chargeCad, ticketChargeCad, drinkCount, drinkUnitChargeCad }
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

    // Only paid orders are visible, so pending or released holds never show as tickets.
    async getTicket(orderId) {
      const snap = await orders().doc(orderId).get()
      if (!snap.exists || snap.get('status') !== 'paid') return null
      return {
        tierLabel: snap.get('tierLabel'),
        checkedInAt: snap.get('checkedInAt') ?? null,
        drinksPurchased: snap.get('drinkCount') ?? 0,
        drinksRemaining: drinksRemaining(snap.data()),
      }
    },

    // Door staff actions. Each runs in a transaction so a double tap cannot check in twice or spend one drink twice.
    async checkIn(orderId) {
      const ref = orders().doc(orderId)
      return getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const order = snap.data()
        if (order.status !== 'paid') return { status: 'not_paid' }
        if (order.checkedInAt) return { status: 'already_in', ...doorView(order) }
        tx.update(ref, { checkedInAt: FieldValue.serverTimestamp() })
        return { status: 'checked_in', ...doorView({ ...order, checkedInAt: true }) }
      })
    },

    async redeemDrink(orderId) {
      const ref = orders().doc(orderId)
      return getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const order = snap.data()
        if (order.status !== 'paid') return { status: 'not_paid' }
        if (!order.checkedInAt) return { status: 'not_checked_in', ...doorView(order) }
        if (drinksRemaining(order) <= 0) return { status: 'no_drinks_left', ...doorView(order) }
        const used = order.drinksRedeemed ?? 0
        tx.update(ref, { drinksRedeemed: used + 1 })
        return { status: 'redeemed', ...doorView({ ...order, drinksRedeemed: used + 1 }) }
      })
    },

    async lookupForDoor(orderId) {
      const snap = await orders().doc(orderId).get()
      if (!snap.exists) return { status: 'not_found' }
      const order = snap.data()
      if (order.status !== 'paid') return { status: 'not_paid' }
      return { status: 'ok', ...doorView(order) }
    },
  }
}

// FESTIVALL ID_CODEs: a signed DJ code in the Bash project, or a Reunion 2026 participant code.
export function createPromoLookup({ getDb, isReunionCode }) {
  return async (idCode) => {
    const artist = await getDb().collection('bash_artists').doc(idCode).get()
    if (artist.exists && artist.get('status') === 'signed') return 'artist'
    return (await isReunionCode(idCode)) ? 'reunion' : null
  }
}

export function createReunionCodeTaken({ isReunionCode }) {
  return async (idCode) => isReunionCode(idCode)
}

// Manual budget entries live in bash_budget_items. Expense and revenue lines share one collection.
export function createBudgetRepo({ getDb }) {
  const items = () => getDb().collection('bash_budget_items')
  const orders = () => getDb().collection('orders')

  return {
    async listItems() {
      const snap = await items().get()
      return snap.docs
        .map((doc) => ({ id: doc.id, ...doc.data() }))
        .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0))
    },

    async addItem(data) {
      const ref = items().doc()
      await ref.set({ ...data, createdAt: FieldValue.serverTimestamp() })
      return ref.id
    },

    async removeItem(id) {
      const ref = items().doc(id)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.delete()
      return true
    },

    async setItemPaid(id, paid) {
      const ref = items().doc(id)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.update({ paid, paidAt: paid ? FieldValue.serverTimestamp() : null })
      return true
    },

    // Every paid order counts as revenue, including DJ-attributed ones. Artist passes carry no money.
    async listPaidOrders() {
      const snap = await orders().where('status', '==', 'paid').get()
      return snap.docs.map((doc) => doc.data()).filter((order) => order.tierId !== 'artist_pass')
    },
  }
}

// Investor offers live in bash_investor_offers, keyed by their private link token.
export function createInvestorRepo({ getDb }) {
  const offers = () => getDb().collection('bash_investor_offers')

  return {
    async list() {
      const snap = await offers().get()
      return snap.docs
        .map((doc) => ({ token: doc.id, ...doc.data() }))
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    },

    async get(token) {
      const snap = await offers().doc(token).get()
      return snap.exists ? { token: snap.id, ...snap.data() } : null
    },

    async create(token, data) {
      await offers().doc(token).set(data)
    },

    async setStatus(token, status, extra = {}) {
      const ref = offers().doc(token)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.update({ ...extra, status, respondedAt: new Date().toISOString() })
      return true
    },

    async setBreakdown(token, showBreakdown) {
      const ref = offers().doc(token)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.update({ showBreakdown })
      return true
    },

    async remove(token) {
      const ref = offers().doc(token)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.delete()
      return true
    },
  }
}

// DJ records live in bash_artists/{code}. Signing issues the artist pass in the same transaction.
export function createArtistRepo({ getDb }) {
  const artists = () => getDb().collection('bash_artists')
  const orders = () => getDb().collection('orders')

  return {
    async createIfAbsent(code, data) {
      try {
        await artists().doc(code).create(data)
        return true
      } catch (error) {
        if (error.code === 6) return false // ALREADY_EXISTS
        throw error
      }
    },

    async get(code) {
      const snap = await artists().doc(code).get()
      return snap.exists ? snap.data() : null
    },

    async setPerformed(code, performed) {
      const ref = artists().doc(code)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.update({ performed, performedAt: performed ? FieldValue.serverTimestamp() : null })
      return true
    },

    async setPaidOut(code, paid) {
      const ref = artists().doc(code)
      const snap = await ref.get()
      if (!snap.exists) return false
      await ref.update({ paidOut: paid, paidOutAt: paid ? FieldValue.serverTimestamp() : null })
      return true
    },

    async sign(code, { signature, signedAt, passOrder, agreementVersion }) {
      const ref = artists().doc(code)
      return getDb().runTransaction(async (tx) => {
        const snap = await tx.get(ref)
        if (!snap.exists) return { status: 'not_found' }
        const artist = snap.data()
        if (artist.status === 'signed') return { status: 'already_signed', passOrderId: artist.passOrderId }

        const passRef = orders().doc()
        tx.set(passRef, {
          ...passOrder,
          status: 'paid',
          tierId: 'artist_pass',
          tierLabel: passOrder.tierLabel ?? 'Artist pass',
          baseCad: 0,
          chargeCad: 0,
          kind: 'artist_pass',
          promoCode: code,
          createdAt: signedAt,
          paidAt: signedAt,
        })
        tx.update(ref, { status: 'signed', signature, signedAt, agreementVersion, passOrderId: passRef.id })
        return { status: 'signed', passOrderId: passRef.id }
      })
    },

    async listArtists() {
      const snap = await artists().get()
      return snap.docs.map((doc) => ({ code: doc.id, ...doc.data() }))
    },

    async listPaidTicketOrders() {
      const snap = await orders().where('status', '==', 'paid').get()
      return snap.docs.map((doc) => doc.data()).filter((order) => order.promoKind === 'artist' && order.tierId !== 'artist_pass')
    },
  }
}
