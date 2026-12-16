// Mirrors `pricing` and `priceLadder` in src/config/theBashConfig.js. Keep these in sync.
export const BASH_CAPACITY = 300
export const REUNION_DISCOUNT_PERCENT = 50
export const DRINK_PRICE_CAD = 5
// Planning estimate of what each drink costs you (beer or cooler by the case). Budget only, not charged to buyers.
export const DRINK_COST_CAD = 3
export const MAX_DRINKS_PER_ORDER = 5

// DJ terms. Mirrors `artistTerms` in src/config/theBashConfig.js.
// Base fee is paid only once the DJ has performed. Commission is a flat amount per ticket bought with their code.
// Buyers using a DJ code get a flat CAD amount off the ticket.
export const ARTIST_TERMS = { basePayoutCad: 50, commissionPerTicketCad: 3, buyerDiscountCad: 5 }

// Early bird ends at the close of Jan 31 2027 in Saskatoon (CST, UTC-6).
export const BASH_PRICE_LADDER = [
  { id: 'early_bird', label: 'Early bird', price: 20, endsAt: '2027-02-01T06:00:00Z', maxTickets: 100 },
  { id: 'regular', label: 'Regular', price: 25 }
]

// Stripe standard card rate for Canadian cards; confirm against the Stripe dashboard.
export const CARD_FEE = { percent: 0.029, fixed: 0.3 }

// Grosses up a base price so the card fee is covered, rounded up to the cent.
export function withCardFee(baseCad) {
  const gross = (baseCad + CARD_FEE.fixed) / (1 - CARD_FEE.percent)
  return Math.ceil(Math.round(gross * 1e6) / 1e4) / 100
}

// Returns the first tier still open at `now` with `soldCount` tickets counted against it.
export function currentTier(ladder, { now, soldCount }) {
  return (
    ladder.find((tier) => {
      const beforeEnd = !tier.endsAt || now < new Date(tier.endsAt)
      const underCap = tier.maxTickets === undefined || soldCount < tier.maxTickets
      return beforeEnd && underCap
    }) ?? null
  )
}

// Discount for a ticket bought with a FESTIVALL ID_CODE. Reunion is a percentage; DJ codes are a flat amount.
export function promoDiscount(promoKind) {
  if (promoKind === 'reunion') return { percent: REUNION_DISCOUNT_PERCENT }
  if (promoKind === 'artist') return { cad: ARTIST_TERMS.buyerDiscountCad }
  return null
}

export function bashTicketTotal({ tier, discount = null }) {
  let baseCad = tier.price
  if (discount?.percent) baseCad = (tier.price * (100 - discount.percent)) / 100
  if (discount?.cad) baseCad = tier.price - discount.cad
  baseCad = Number(baseCad.toFixed(2))
  return { baseCad, chargeCad: withCardFee(baseCad) }
}

// Ticket plus optional drinks in one checkout. Drinks are never discounted. Each line is grossed up
// for the card fee, and chargeCad is the all-in total the webhook checks against Stripe.
export function bashOrderTotal({ tier, discount = null, drinks = 0 }) {
  const ticket = bashTicketTotal({ tier, discount })
  const drinkUnitChargeCad = withCardFee(DRINK_PRICE_CAD)
  const ticketCents = Math.round(ticket.chargeCad * 100)
  const drinkUnitCents = Math.round(drinkUnitChargeCad * 100)
  return {
    baseCad: Number((ticket.baseCad + drinks * DRINK_PRICE_CAD).toFixed(2)),
    chargeCad: (ticketCents + drinks * drinkUnitCents) / 100,
    ticketChargeCad: ticket.chargeCad,
    drinkCount: drinks,
    drinkUnitChargeCad,
  }
}
