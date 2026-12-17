export const WEDDING_RATES = Object.freeze({
  basePrice: 1000,
  baseHours: 4,
  extraHourRate: 75,
  lightingAddon: 100,
  flipbookAddon: 250,
  // CRA automobile allowance rate (first 5,000 km, 2025). Verify before each season.
  travelPerKm: 0.72,
  // Richard, SK quote is charged for the return trip.
  travelRoundTrip: true
})

const money = (value) => Math.round(value * 100) / 100

export function estimateWeddingGig({
  hours,
  services = [],
  distanceKm = 0,
  rates = WEDDING_RATES
} = {}) {
  const requestedHours = Number(hours) || rates.baseHours
  const extraHours = Math.max(0, Math.ceil(requestedHours - rates.baseHours))
  const wants = new Set(services)
  const lines = [{ label: `Base package (${rates.baseHours} hours)`, amount: rates.basePrice }]

  if (extraHours > 0) {
    lines.push({
      label: `Extra time (${extraHours} hour${extraHours === 1 ? '' : 's'})`,
      amount: extraHours * rates.extraHourRate
    })
  }
  if (wants.has('lighting')) {
    lines.push({ label: 'Lighting add-on', amount: rates.lightingAddon })
  }
  if (wants.has('flipbook')) {
    lines.push({ label: 'Flipbook keepsake station', amount: rates.flipbookAddon })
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
