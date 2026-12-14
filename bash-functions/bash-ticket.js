// Firestore auto IDs are 20 characters. Anything else is rejected before a lookup.
const orderIdPattern = /^[A-Za-z0-9]{20}$/

const ticketNotFound = 'We could not find that ticket.'

// Public ticket view. Only fields the ticket needs. Buyer email and promo codes stay private.
export function createTicketHandler({ getTicket }) {
  return {
    async ticket(req, res) {
      if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
      const id = typeof req.query?.id === 'string' ? req.query.id.trim() : ''
      if (!orderIdPattern.test(id)) return res.status(404).json({ error: ticketNotFound })

      const order = await getTicket(id)
      if (!order) return res.status(404).json({ error: ticketNotFound })

      return res.status(200).json({
        id,
        tierLabel: order.tierLabel,
        admitCount: 1,
        checkedIn: Boolean(order.checkedInAt),
        drinksPurchased: order.drinksPurchased ?? 0,
        drinksLeft: order.drinksRemaining ?? 0,
      })
    },
  }
}
