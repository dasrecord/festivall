// Firestore auto IDs are 20 characters. Anything else is rejected before a lookup.
const orderIdPattern = /^[A-Za-z0-9]{20}$/

// Door staff endpoints. Admin only. Every action is a transaction in the store, so a double tap cannot double-spend.
export function createDoorHandlers({ store, isAdmin }) {
  async function guard(req, res, method) {
    if (req.method !== method) {
      res.status(405).json({ error: 'Method not allowed' })
      return null
    }
    if (!(await isAdmin(req))) {
      res.status(401).json({ error: 'Not authorized.' })
      return null
    }
    const raw = req.query?.id ?? req.body?.id
    const orderId = typeof raw === 'string' ? raw.trim() : ''
    if (!orderIdPattern.test(orderId)) {
      res.status(400).json({ error: 'A valid ticket ID is required.' })
      return null
    }
    return orderId
  }

  return {
    async lookup(req, res) {
      const id = await guard(req, res, 'GET')
      if (!id) return
      return res.status(200).json(await store.lookupForDoor(id))
    },
    async checkIn(req, res) {
      const id = await guard(req, res, 'POST')
      if (!id) return
      return res.status(200).json(await store.checkIn(id))
    },
    async redeemDrink(req, res) {
      const id = await guard(req, res, 'POST')
      if (!id) return
      return res.status(200).json(await store.redeemDrink(id))
    },
  }
}
