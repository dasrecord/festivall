import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BASH_PRICE_LADDER, bashOrderTotal, bashTicketTotal, currentTier, promoDiscount, withCardFee } from './bash-pricing.js'

const [earlyBird, regular] = BASH_PRICE_LADDER

test('early bird is open before the cutoff and under 100 tickets', () => {
  const tier = currentTier(BASH_PRICE_LADDER, { now: new Date('2027-01-15T12:00:00Z'), soldCount: 99 })
  assert.equal(tier.id, earlyBird.id)
})

test('early bird closes at 100 tickets', () => {
  const tier = currentTier(BASH_PRICE_LADDER, { now: new Date('2027-01-15T12:00:00Z'), soldCount: 100 })
  assert.equal(tier.id, regular.id)
})

test('early bird closes at the end of Jan 31 in Saskatoon', () => {
  const justBefore = currentTier(BASH_PRICE_LADDER, { now: new Date('2027-02-01T05:59:59Z'), soldCount: 0 })
  const justAfter = currentTier(BASH_PRICE_LADDER, { now: new Date('2027-02-01T06:00:00Z'), soldCount: 0 })
  assert.equal(justBefore.id, earlyBird.id)
  assert.equal(justAfter.id, regular.id)
})

test('currentTier returns null for an empty ladder', () => {
  assert.equal(currentTier([], { now: new Date(), soldCount: 0 }), null)
})

test('card fee is grossed up and rounded up to the cent', () => {
  assert.equal(withCardFee(20), 20.91)
  assert.equal(withCardFee(25), 26.06)
})

test('Reunion discount halves the tier price before the card fee', () => {
  const discount = promoDiscount('reunion')
  assert.deepEqual(bashTicketTotal({ tier: regular, discount }), { baseCad: 12.5, chargeCad: withCardFee(12.5) })
  assert.deepEqual(bashTicketTotal({ tier: regular, discount: null }), { baseCad: 25, chargeCad: 26.06 })
})

test('DJ code takes a flat $5 off the open tier', () => {
  const discount = promoDiscount('artist')
  assert.deepEqual(bashTicketTotal({ tier: earlyBird, discount }), { baseCad: 15, chargeCad: withCardFee(15) })
  assert.deepEqual(bashTicketTotal({ tier: regular, discount }), { baseCad: 20, chargeCad: withCardFee(20) })
})

test('no promo means no discount', () => {
  assert.equal(promoDiscount(null), null)
})

test('drinks add a grossed-up line each and are never discounted', () => {
  const discount = promoDiscount('reunion')
  const total = bashOrderTotal({ tier: regular, discount, drinks: 3 })
  const drinkUnit = withCardFee(5)
  assert.equal(total.drinkCount, 3)
  assert.equal(total.drinkUnitChargeCad, drinkUnit)
  assert.equal(total.ticketChargeCad, withCardFee(12.5))
  assert.equal(total.baseCad, 27.5)
  assert.equal(total.chargeCad, (Math.round(withCardFee(12.5) * 100) + 3 * Math.round(drinkUnit * 100)) / 100)
})

test('zero drinks leaves the ticket total unchanged', () => {
  const total = bashOrderTotal({ tier: earlyBird, drinks: 0 })
  assert.equal(total.chargeCad, withCardFee(20))
  assert.equal(total.drinkCount, 0)
})
