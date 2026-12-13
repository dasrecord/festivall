import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mealCardTotal, seasonalDiscountAmount, ticketCardTotal, withCardFee } from './reunion-pricing.js'

test('withCardFee grosses up so the net after Stripe fees covers the base price', () => {
  assert.equal(withCardFee(200), 206.29)
  assert.equal(withCardFee(30), 31.21)
  assert.equal(withCardFee(15), 15.76)
})

test('ticketCardTotal applies card fee to a plain Weekend Pass', () => {
  assert.deepEqual(ticketCardTotal({ ticket_type: 'Weekend Pass', ticket_quantity: 1 }, null), {
    baseCad: 200,
    chargeCad: 206.29
  })
})

test('ticketCardTotal includes meal packages in the base before the fee', () => {
  assert.deepEqual(
    ticketCardTotal({ ticket_type: 'Weekend Pass', ticket_quantity: 1, meal_packages: 2 }, null),
    { baseCad: 260, chargeCad: 268.08 }
  )
})

test('ticketCardTotal applies a percent seasonal promo before the fee', () => {
  const promo = { promoType: 'discount', discountType: 'percent', discountValue: 10 }
  assert.deepEqual(ticketCardTotal({ ticket_type: 'Weekend Pass', ticket_quantity: 1 }, promo), {
    baseCad: 180,
    chargeCad: 185.69
  })
})

test('giveaway promos never discount the card total', () => {
  const promo = { promoType: 'giveaway', discountType: 'percent', discountValue: 50 }
  assert.equal(seasonalDiscountAmount(promo, { ticketsSubtotal: 200, subtotal: 200 }), 0)
})

test('discount respects minimum spend and maximum cap', () => {
  const belowMinimum = { promoType: 'discount', discountType: 'fixed', discountValue: 20, minimumSpend: 300 }
  assert.equal(seasonalDiscountAmount(belowMinimum, { ticketsSubtotal: 200, subtotal: 200 }), 0)

  const capped = { promoType: 'discount', discountType: 'percent', discountValue: 50, maxDiscountAmount: 25 }
  assert.equal(seasonalDiscountAmount(capped, { ticketsSubtotal: 200, subtotal: 200 }), 25)
})

test('mealCardTotal prices ad hoc meals with the fee', () => {
  assert.deepEqual(mealCardTotal(1), { baseCad: 15, chargeCad: 15.76 })
  assert.deepEqual(mealCardTotal(2), { baseCad: 30, chargeCad: 31.21 })
})
