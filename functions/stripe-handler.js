import { mealCardTotal, REUNION_YEAR, ticketCardTotal, ticketPriceFor } from './reunion-pricing.js'

const idCodePattern = /^[a-z0-9]{5}$/
const maxMealQuantity = 20

function describeTicketOrder(order) {
  const parts = []
  const quantity = Number(order.ticket_quantity || 0)
  const meals = Number(order.meal_packages || 0)
  if (quantity > 0) parts.push(`${quantity} × ${order.ticket_type}`)
  if (meals > 0) parts.push(`${meals} meal package(s)`)
  return `Reunion ${REUNION_YEAR}: ${parts.join(' + ')}`
}

function returnUrls(siteUrl, kind, idCode) {
  const query = `kind=${kind}&id_code=${idCode}`
  return {
    success_url: `${siteUrl}/reunion-stripe-success?${query}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl}/reunion-stripe-failure?${query}`
  }
}

export function createStripeCheckoutHandler({ createSession, store, getSiteUrl, logError }) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const fail = (status, error) => res.status(status).json({ error })

    if (req.method !== 'POST') return fail(405, 'Method not allowed')

    const { kind, id_code: idCode, meal_quantity: mealQuantity } = req.body || {}
    if (typeof idCode !== 'string' || !idCodePattern.test(idCode)) return fail(400, 'Invalid ID code.')
    if (kind !== 'ticket' && kind !== 'meal') return fail(400, 'Invalid checkout type.')

    try {
      const siteUrl = getSiteUrl()
      const participant = await store.getParticipant(idCode)
      if (!participant) return fail(404, 'Order not found.')

      const order = participant.order || {}
      if (order.paid === true) return fail(409, 'This order has already been paid.')

      const email = participant.contact?.email
      const customerEmail = typeof email === 'string' && email.includes('@') ? email : undefined

      if (kind === 'ticket') {
        if (order.payment_type !== 'stripe') return fail(400, 'This order is not set to card payment.')
        const quantity = Number(order.ticket_quantity || 0)
        const meals = Number(order.meal_packages || 0)
        if (!Number.isInteger(quantity) || quantity < 0) return fail(400, 'Invalid ticket quantity.')
        if (quantity > 0 && !ticketPriceFor(order.ticket_type)) return fail(400, 'Invalid ticket type.')
        if (quantity === 0 && meals === 0) return fail(400, 'Nothing to purchase.')

        const promo = order.promo_campaign_id ? await store.getPromo(order.promo_campaign_id) : null
        const { chargeCad } = ticketCardTotal(order, promo)

        const session = await createSession({
          mode: 'payment',
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'cad',
                unit_amount: Math.round(chargeCad * 100),
                product_data: { name: describeTicketOrder(order) }
              }
            }
          ],
          client_reference_id: idCode,
          metadata: { kind: 'ticket', id_code: idCode },
          customer_email: customerEmail,
          billing_address_collection: 'required',
          ...returnUrls(siteUrl, 'ticket', idCode)
        })

        await store.recordTicketCheckout(idCode, { sessionId: session.id, chargeCad })
        return res.status(200).json({ url: session.url })
      }

      if (!Number.isInteger(mealQuantity) || mealQuantity < 1 || mealQuantity > maxMealQuantity) {
        return fail(400, `Meal quantity must be between 1 and ${maxMealQuantity}.`)
      }

      const { chargeCad } = mealCardTotal(mealQuantity)
      const session = await createSession({
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'cad',
              unit_amount: Math.round(chargeCad * 100),
              product_data: { name: `Reunion ${REUNION_YEAR}: ${mealQuantity} meal ticket(s)` }
            }
          }
        ],
        client_reference_id: idCode,
        metadata: { kind: 'meal', id_code: idCode, meal_quantity: String(mealQuantity) },
        customer_email: customerEmail,
        billing_address_collection: 'required',
        ...returnUrls(siteUrl, 'meal', idCode)
      })

      await store.recordMealCheckout(idCode, {
        timestamp: new Date().toISOString(),
        meal_quantity: mealQuantity,
        payment_type: 'stripe',
        fiat_total: chargeCad,
        id_code: idCode,
        status: 'pending',
        stripe_session_id: session.id
      })
      return res.status(200).json({ url: session.url })
    } catch (error) {
      logError(error)
      return fail(502, 'Could not start card checkout. Please try again.')
    }
  }
}

export function createStripeWebhookHandler({ constructEvent, store, deliverTicket, deliverMeal, logError }) {
  async function handleTicketPayment(session) {
    const idCode = session.metadata.id_code
    const result = await store.markTicketPaid(idCode, session)
    if (result.status !== 'paid') {
      logError(new Error(`Ticket payment ${session.id} for ${idCode} needs review: ${result.status}`))
      return
    }
    if (result.shouldDeliver) {
      await deliverTicket({ participant: result.participant, idCode })
      await store.markTicketDelivered(idCode)
    }
  }

  async function handleMealPayment(session) {
    const idCode = session.metadata.id_code
    const result = await store.markMealPaid(idCode, session)
    if (result.status !== 'paid' && result.status !== 'duplicate') {
      logError(new Error(`Meal payment ${session.id} for ${idCode} needs review: ${result.status}`))
      return
    }
    if (result.shouldNotify) {
      await deliverMeal({ participant: result.participant, entry: result.entry, idCode })
      await store.markMealNotified(idCode, session.id)
    }
  }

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
    if (session.payment_status !== 'paid') return res.status(200).json({ received: true })

    try {
      const kind = session.metadata?.kind
      if (kind === 'ticket') await handleTicketPayment(session)
      else if (kind === 'meal') await handleMealPayment(session)
      else logError(new Error(`Stripe session ${session.id} has unknown kind "${kind}"`))
      return res.status(200).json({ received: true })
    } catch (error) {
      logError(error)
      // Non-2xx makes Stripe retry; the store and delivery steps are idempotent.
      return res.status(500).json({ error: 'Processing failed' })
    }
  }
}
