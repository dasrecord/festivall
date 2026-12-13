// Mirrors `pricing` and the festival year in src/config/festivalConfig.js and the seasonal
// promo rules in src/views/ReunionTicketsView.vue. Keep these in sync when prices change.
export const REUNION_YEAR = 2027

export const REUNION_PRICING = {
  weekendPass: 200,
  dayPass: 100,
  mealPackage: 30,
  mealAdHocPrice: 15
}

// Stripe standard card rate for Canadian cards; confirm against the Stripe dashboard.
export const CARD_FEE = { percent: 0.029, fixed: 0.3 }

// Grosses up a base price so the card fee is covered, rounded up to the cent.
export function withCardFee(baseCad) {
  const gross = (baseCad + CARD_FEE.fixed) / (1 - CARD_FEE.percent)
  return Math.ceil(Math.round(gross * 1e6) / 1e4) / 100
}

export function ticketPriceFor(ticketType) {
  if (ticketType === 'Weekend Pass') return REUNION_PRICING.weekendPass
  if (ticketType === 'Day Pass') return REUNION_PRICING.dayPass
  return 0
}

export function seasonalDiscountAmount(promo, { ticketsSubtotal, subtotal }) {
  if (!promo || promo.promoType === 'giveaway') return 0
  if (promo.minimumSpend && subtotal < promo.minimumSpend) return 0
  const value = Number(promo.discountValue) || 0
  const discount = promo.discountType === 'percent' ? (ticketsSubtotal * value) / 100 : value
  const cap = promo.maxDiscountAmount ?? Number.POSITIVE_INFINITY
  return Math.max(0, Math.min(ticketsSubtotal, discount, cap))
}

// Card orders get the seasonal promo but never the Bitcoin discount, so the card
// total is (tickets + meals - promo) plus the card fee gross-up.
export function ticketCardTotal(order, promo) {
  const ticketsSubtotal = ticketPriceFor(order.ticket_type) * Number(order.ticket_quantity || 0)
  const mealsSubtotal = REUNION_PRICING.mealPackage * Number(order.meal_packages || 0)
  const subtotal = ticketsSubtotal + mealsSubtotal
  const discount = seasonalDiscountAmount(promo, { ticketsSubtotal, subtotal })
  const baseCad = Number((subtotal - discount).toFixed(2))
  return { baseCad, chargeCad: withCardFee(baseCad) }
}

export function mealCardTotal(mealQuantity) {
  const baseCad = Number((REUNION_PRICING.mealAdHocPrice * mealQuantity).toFixed(2))
  return { baseCad, chargeCad: withCardFee(baseCad) }
}
