// Mirrors `pricing` and `priceLadder` in src/config/theBashConfig.js. Keep these in sync.
export const BASH_CAPACITY = 300
export const REUNION_DISCOUNT_PERCENT = 50

// DJ terms. Mirrors `artistTerms` in src/config/theBashConfig.js.
// Pool = poolPercent of base revenue from tickets bought with DJ codes, split by each DJ's share of tickets.
export const ARTIST_TERMS = { basePayoutCad: 50, poolPercent: 10, buyerDiscount: true }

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

export function bashTicketTotal({ tier, reunionDiscount }) {
  const baseCad = reunionDiscount
    ? Number(((tier.price * (100 - REUNION_DISCOUNT_PERCENT)) / 100).toFixed(2))
    : tier.price
  return { baseCad, chargeCad: withCardFee(baseCad) }
}
