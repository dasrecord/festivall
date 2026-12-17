import { test } from 'node:test'
import assert from 'node:assert/strict'
import { estimateWeddingGig, WEDDING_RATES } from './wedding-pricing.js'

test('base package covers four hours with no add-ons or travel', () => {
  const estimate = estimateWeddingGig({ hours: 4 })
  assert.equal(estimate.total, 1000)
  assert.equal(estimate.extraHours, 0)
})

test('extra hours are billed per started hour beyond the base', () => {
  assert.equal(estimateWeddingGig({ hours: 6 }).total, 1150)
  assert.equal(estimateWeddingGig({ hours: 5.5 }).extraHours, 2)
})

test('lighting and flipbook add-ons are priced separately', () => {
  const estimate = estimateWeddingGig({ hours: 4, services: ['lighting', 'flipbook', 'dj'] })
  assert.equal(estimate.total, 1350)
})

test('travel is charged round trip at the per-km rate', () => {
  const estimate = estimateWeddingGig({ hours: 4, distanceKm: 109 })
  const travel = estimate.lines.find((line) => line.label.startsWith('Travel'))
  assert.equal(travel.amount, 156.96)
  assert.match(travel.label, /218 km/)
})

test('one-way travel is used when round trip is disabled', () => {
  const rates = { ...WEDDING_RATES, travelRoundTrip: false }
  const estimate = estimateWeddingGig({ hours: 4, distanceKm: 100, rates })
  assert.equal(estimate.total, 1072)
})

test('full quote combines every line', () => {
  const estimate = estimateWeddingGig({
    hours: 6,
    services: ['lighting', 'flipbook'],
    distanceKm: 109
  })
  assert.equal(estimate.total, 1656.96)
})
