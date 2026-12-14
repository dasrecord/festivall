import { BASH_CAPACITY, BASH_PRICE_LADDER, MAX_DRINKS_PER_ORDER, bashOrderTotal, promoDiscount } from './bash-pricing.js'

const idCodePattern = /^[a-z0-9]{5}$/
// Stripe sessions expire after 30 minutes at minimum; the reservation outlasts the session.
const SESSION_MINUTES = 31
const HEARD_FROM_MAX = 80

// findPromoCode resolves a FESTIVALL ID_CODE to 'reunion', 'artist', or null.
export function createBashCheckoutHandler({ store, findPromoCode, createSession, getSiteUrl, now = () => new Date(), logError }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })

    if (req.method !== 'POST') return fail(405, 'Method not allowed')

    const rawCode = req.body?.id_code
    let idCode = null
    if (rawCode !== undefined && rawCode !== null && rawCode !== '') {
      if (typeof rawCode !== 'string' || !idCodePattern.test(rawCode.trim().toLowerCase())) {
        return fail(400, 'That ID code does not look right. Codes are 5 letters or numbers.')
      }
      idCode = rawCode.trim().toLowerCase()
    }

    const heardFromRaw = typeof req.body?.heard_from === 'string' ? req.body.heard_from.trim() : ''
    const heardFrom = heardFromRaw.slice(0, HEARD_FROM_MAX) || null

    const drinks = req.body?.drinks ?? 0
    if (!Number.isInteger(drinks) || drinks < 0 || drinks > MAX_DRINKS_PER_ORDER) {
      return fail(400, `Drinks must be a whole number from 0 to ${MAX_DRINKS_PER_ORDER}.`)
    }

    try {
      const promoKind = idCode ? await findPromoCode(idCode) : null
      if (idCode && !promoKind) return fail(400, 'That FESTIVALL ID_CODE was not found.')
      const discount = promoDiscount(promoKind)

      const current = now()
      const reservation = await store.reserveTicket({
        now: current,
        capacity: BASH_CAPACITY,
        ladder: BASH_PRICE_LADDER,
        promoCode: idCode,
        promoKind,
        heardFrom,
        pricingFor: (tier) => bashOrderTotal({ tier, discount, drinks })
      })

      if (reservation.status === 'sold_out') return fail(409, 'The Bash is sold out.')
      if (reservation.status === 'code_used') return fail(409, 'That FESTIVALL ID_CODE has already been used for a discount ticket.')

      const siteUrl = getSiteUrl()
      const lineItems = [
        {
          quantity: 1,
          price_data: {
            currency: 'cad',
            unit_amount: Math.round(reservation.ticketChargeCad * 100),
            product_data: { name: `The Bash 2027 — ${reservation.tierLabel}${discount ? ' (FESTIVALL ID_CODE discount)' : ''}` }
          }
        }
      ]
      if (reservation.drinkCount > 0) {
        lineItems.push({
          quantity: reservation.drinkCount,
          price_data: {
            currency: 'cad',
            unit_amount: Math.round(reservation.drinkUnitChargeCad * 100),
            product_data: { name: 'The Bash 2027 — Drink ticket' }
          }
        })
      }

      try {
        const session = await createSession({
          mode: 'payment',
          line_items: lineItems,
          client_reference_id: reservation.orderId,
          metadata: { kind: 'bash_ticket', order_id: reservation.orderId, drink_count: String(reservation.drinkCount) },
          billing_address_collection: 'required',
          expires_at: Math.floor(current.getTime() / 1000) + SESSION_MINUTES * 60,
          success_url: `${siteUrl}/bash/success?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${siteUrl}/bash/tickets?cancelled=1`
        })
        await store.attachSession(reservation.orderId, session.id)
        return res.status(200).json({ url: session.url })
      } catch (error) {
        await store.releaseOrder(reservation.orderId)
        throw error
      }
    } catch (error) {
      logError(error)
      return fail(502, 'Could not start checkout. Please try again.')
    }
  }
}

export function createBashWebhookHandler({ constructEvent, store, onPaid, logError }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (req.method !== 'POST') return res.status(405).send('Method not allowed')

    let event
    try {
      event = constructEvent(req.rawBody, req.get('stripe-signature'))
    } catch (error) {
      logError(error)
      return res.status(400).send('Invalid signature')
    }

    if (event.type !== 'checkout.session.completed') return res.status(200).json({ received: true })

    const session = event.data.object
    if (session.metadata?.kind !== 'bash_ticket') return res.status(200).json({ received: true })
    if (session.payment_status !== 'paid') return res.status(200).json({ received: true })

    try {
      const result = await store.markPaid(session.metadata.order_id, {
        sessionId: session.id,
        amountTotalCents: session.amount_total,
        email: session.customer_details?.email ?? null
      })
      if (result.status === 'amount_mismatch' || result.status === 'not_found') {
        logError(new Error(`Bash ticket ${session.id} needs review: ${result.status}`))
      }
      if (result.status === 'paid' && onPaid) {
        // Runs once per order (markPaid is a transaction). A failed email must not make Stripe retry, which would now return 'duplicate'.
        try {
          await onPaid({
            orderId: session.metadata.order_id,
            email: session.customer_details?.email ?? null,
            name: session.customer_details?.name ?? '',
          })
        } catch (error) {
          logError(error)
        }
      }
      return res.status(200).json({ received: true })
    } catch (error) {
      logError(error)
      // Non-2xx makes Stripe retry; markPaid is idempotent on the session id.
      return res.status(500).json({ error: 'Processing failed' })
    }
  }
}
