export const WEDDING_RATES = Object.freeze({
  basePrice: 1000,
  baseHours: 4,
  extraHourRate: 75,
  lightingAddon: 100,
  flipbookAddon: 250,
  ceremonyAddon: 100,
  // Full set mixed and mastered, delivered after the event.
  masteredMixAddon: 50,
  // CRA automobile allowance rate (first 5,000 km, 2025). Verify before each season.
  travelPerKm: 0.72,
  // Richard, SK quote is charged for the return trip.
  travelRoundTrip: true
})

const money = (value) => Math.round(value * 100) / 100

export function estimateWeddingGig({
  hours,
  cocktailHours = 0,
  services = [],
  distanceKm = 0,
  rates = WEDDING_RATES
} = {}) {
  const wants = new Set(services)
  const receptionHours = Number(hours) || rates.baseHours
  // Cocktail hour is billed as time on the clock, on top of the reception hours.
  const cocktail = wants.has('cocktail') ? Math.max(0, Number(cocktailHours) || 0) : 0
  const requestedHours = receptionHours + cocktail
  const extraHours = Math.max(0, Math.ceil(requestedHours - rates.baseHours))
  const lines = [{ label: `Base package (${rates.baseHours} hours)`, amount: rates.basePrice }]

  if (extraHours > 0) {
    const includesCocktail = cocktail > 0 && requestedHours > rates.baseHours
    lines.push({
      label: `Extra time (${extraHours} hour${extraHours === 1 ? '' : 's'}${includesCocktail ? ', includes cocktail hour' : ''})`,
      amount: extraHours * rates.extraHourRate
    })
  }
  if (wants.has('ceremony')) {
    lines.push({ label: 'Ceremony audio premium', amount: rates.ceremonyAddon })
  }
  if (wants.has('lighting')) {
    lines.push({ label: 'Lighting add-on', amount: rates.lightingAddon })
  }
  if (wants.has('flipbook')) {
    lines.push({ label: 'Flipbook keepsake station', amount: rates.flipbookAddon })
  }
  if (wants.has('masteredMix')) {
    lines.push({ label: 'Mastered wedding mix keepsake', amount: rates.masteredMixAddon })
  }

  const km = Math.max(0, Number(distanceKm) || 0)
  const travelKm = rates.travelRoundTrip ? km * 2 : km
  if (travelKm > 0) {
    lines.push({
      label: `Travel (${Math.round(travelKm)} km at CRA rate)`,
      amount: travelKm * rates.travelPerKm
    })
  }

  const total = lines.reduce((sum, line) => sum + line.amount, 0)
  return {
    lines: lines.map((line) => ({ ...line, amount: money(line.amount) })),
    total: money(total),
    extraHours
  }
}
