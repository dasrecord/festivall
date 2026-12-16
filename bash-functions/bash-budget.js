import { ARTIST_TERMS, DRINK_COST_CAD, DRINK_PRICE_CAD } from './bash-pricing.js'

// Manual expense categories. DJ and crew costs are derived from bash_artists, not entered by hand.
export const EXPENSE_CATEGORIES = ['infrastructure', 'marketing', 'food', 'miscellaneous']

const MAX_AMOUNT_CAD = 100000
const itemIdPattern = /^[A-Za-z0-9]{20}$/
const codePattern = /^[a-z0-9]{5}$/

const cents = (value) => Math.round(value * 100) / 100
const sumOf = (list, key) => cents(list.reduce((sum, item) => sum + (item[key] || 0), 0))

function personLine(artist, artistOrders, commissionPerTicketCad) {
  const tickets = artistOrders.filter((order) => order.promoCode === artist.code).length
  const baseCad = cents(artist.basePayoutCad ?? ARTIST_TERMS.basePayoutCad)
  const commissionCad = cents(tickets * commissionPerTicketCad)
  return {
    code: artist.code,
    role: artist.role ?? 'dj',
    crewRole: artist.crewRole ?? '',
    name: artist.actName || artist.name || '',
    performed: artist.performed === true,
    tickets,
    baseCad,
    commissionCad,
    totalCad: cents(baseCad + commissionCad),
    paidOut: artist.paidOut === true,
  }
}

// Money view for the Bash. Committed = everything owed or spent. Paid = money already out the door.
// Ticket revenue uses baseCad, which excludes the card fee passed to buyers. An order's baseCad includes its drinks,
// so drink revenue is split out and drink cost is committed.
export function computeBudget({ artists, orders, items, commissionPerTicketCad }) {
  const artistOrders = orders.filter((order) => order.promoKind === 'artist')
  const people = artists
    .filter((artist) => artist.status === 'signed')
    .map((artist) => personLine(artist, artistOrders, commissionPerTicketCad))

  const djs = people.filter((person) => person.role !== 'crew')
  const crew = people.filter((person) => person.role === 'crew')
  const personPaid = (list) => sumOf(list.filter((person) => person.paidOut), 'totalCad')

  const categories = {}
  EXPENSE_CATEGORIES.forEach((category) => {
    const list = items.filter((item) => item.kind === 'expense' && item.category === category)
    categories[category] = {
      committedCad: sumOf(list, 'amount'),
      paidCad: sumOf(list.filter((item) => item.paid === true), 'amount'),
      items: list,
    }
  })
  const manualCommitted = EXPENSE_CATEGORIES.reduce((sum, c) => sum + categories[c].committedCad, 0)
  const manualPaid = EXPENSE_CATEGORIES.reduce((sum, c) => sum + categories[c].paidCad, 0)

  const otherItems = items.filter((item) => item.kind === 'revenue')
  const drinkCount = orders.reduce((sum, order) => sum + (order.drinkCount || 0), 0)
  const drinksCad = cents(drinkCount * DRINK_PRICE_CAD)
  const drinkCostCad = cents(drinkCount * DRINK_COST_CAD)
  const ticketsCad = cents(sumOf(orders, 'baseCad') - drinksCad)
  const otherCad = sumOf(otherItems, 'amount')
  const revenueCad = cents(ticketsCad + drinksCad + otherCad)

  const committedCad = cents(sumOf(people, 'totalCad') + manualCommitted + drinkCostCad)
  const paidCad = cents(personPaid(people) + manualPaid)

  return {
    revenue: { ticketsCad, ticketCount: orders.length, drinksCad, drinkCount, otherCad, totalCad: revenueCad, items: otherItems },
    drinks: { revenueCad: drinksCad, costCad: drinkCostCad, marginCad: cents(drinksCad - drinkCostCad) },
    djs: { lines: djs, committedCad: sumOf(djs, 'totalCad'), paidCad: personPaid(djs) },
    crew: { lines: crew, committedCad: sumOf(crew, 'totalCad'), paidCad: personPaid(crew) },
    categories,
    totals: {
      revenueCad,
      committedCad,
      paidCad,
      outstandingCad: cents(committedCad - paidCad),
      netCad: cents(revenueCad - committedCad),
    },
  }
}

// Validates an item from the admin form. Returns { value } or { error }.
export function validateItem(input) {
  const kind = input?.kind
  if (kind !== 'expense' && kind !== 'revenue') return { error: 'Entry type must be expense or revenue.' }

  const label = typeof input.label === 'string' ? input.label.trim() : ''
  if (!label || label.length > 80) return { error: 'A description up to 80 characters is required.' }

  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT_CAD) {
    return { error: `Amount must be between $0.01 and $${MAX_AMOUNT_CAD.toLocaleString('en-CA')}.` }
  }

  let category = 'other'
  if (kind === 'expense') {
    if (!EXPENSE_CATEGORIES.includes(input.category)) return { error: 'Choose a valid expense category.' }
    category = input.category
  }

  return { value: { kind, category, label, amount: cents(amount), paid: false } }
}

export function createBudgetHandlers({ artistRepo, budgetRepo, isAdmin, commissionPerTicketCad, logError }) {
  const fail = (res, status, error) => res.status(status).json({ error })

  async function requireAdmin(req, res, method) {
    if (req.method !== method) {
      fail(res, 405, 'Method not allowed')
      return false
    }
    if (await isAdmin(req)) return true
    fail(res, 401, 'Not authorized.')
    return false
  }

  return {
    async report(req, res) {
      if (!(await requireAdmin(req, res, 'GET'))) return
      try {
        const [artists, orders, items] = await Promise.all([
          artistRepo.listArtists(),
          budgetRepo.listPaidOrders(),
          budgetRepo.listItems(),
        ])
        return res.status(200).json(computeBudget({ artists, orders, items, commissionPerTicketCad }))
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not build the budget.')
      }
    },

    async update(req, res) {
      if (!(await requireAdmin(req, res, 'POST'))) return
      const action = req.body?.action
      try {
        if (action === 'addItem') {
          const result = validateItem(req.body)
          if (result.error) return fail(res, 400, result.error)
          const id = await budgetRepo.addItem(result.value)
          return res.status(200).json({ id })
        }

        if (action === 'removeItem' || action === 'setItemPaid') {
          const id = typeof req.body?.id === 'string' ? req.body.id.trim() : ''
          if (!itemIdPattern.test(id)) return fail(res, 400, 'A valid entry ID is required.')
          if (action === 'removeItem') {
            const removed = await budgetRepo.removeItem(id)
            return removed ? res.status(200).json({ ok: true }) : fail(res, 404, 'Entry not found.')
          }
          if (typeof req.body?.paid !== 'boolean') return fail(res, 400, 'paid must be true or false.')
          const updated = await budgetRepo.setItemPaid(id, req.body.paid)
          return updated ? res.status(200).json({ ok: true }) : fail(res, 404, 'Entry not found.')
        }

        if (action === 'setPayoutPaid') {
          const code = typeof req.body?.code === 'string' ? req.body.code.trim().toLowerCase() : ''
          if (!codePattern.test(code)) return fail(res, 400, 'A valid artist code is required.')
          if (typeof req.body?.paid !== 'boolean') return fail(res, 400, 'paid must be true or false.')
          const updated = await artistRepo.setPaidOut(code, req.body.paid)
          return updated ? res.status(200).json({ ok: true }) : fail(res, 404, 'Artist not found.')
        }

        return fail(res, 400, 'Unknown budget action.')
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not update the budget.')
      }
    },
  }
}
