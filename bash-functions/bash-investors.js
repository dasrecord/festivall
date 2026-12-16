import { randomBytes } from 'node:crypto'

import { INVESTOR_AGREEMENT_VERSION } from './bash-agreements.js'

// Investors together get this share of gross profit. Each investor's slice of the pool is their stake divided by total capital.
export const INVESTOR_PROFIT_SHARE = 0.5
export const SALES_LEVELS = [0.25, 0.5, 1]
export const SPLIT_COUNTS = [2, 3, 4]

const MAX_AMOUNT_CAD = 100000
const tokenPattern = /^[a-z0-9]{20}$/
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const offerNotFound = 'We could not find that offer. Check the email address it was sent to.'
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'

const cents = (value) => Math.round(value * 100) / 100
const safeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '')

// Fills the ladder in order. Each tier's maxTickets is a cumulative sales count, as in currentTier.
export function ticketRevenueAtCapacity(ladder, capacity) {
  let sold = 0
  let total = 0
  for (const tier of ladder) {
    const upTo = Math.min(capacity, tier.maxTickets ?? Infinity)
    const count = Math.max(0, upTo - sold)
    total += count * tier.price
    sold += count
    if (sold >= capacity) break
  }
  return cents(total)
}

// The deal is derived from the budget: committed costs are what must be covered before profit exists.
export function dealFromBudget({ budget, ladder, capacity }) {
  return {
    profitSharePct: INVESTOR_PROFIT_SHARE * 100,
    capacity,
    ticketRevenueAtCapacityCad: ticketRevenueAtCapacity(ladder, capacity),
    otherRevenueCad: budget.revenue.otherCad,
    committedCad: budget.totals.committedCad,
  }
}

// One offer, all sales levels and split counts. amountCad is the stake in a 2-way split. Total capital is fixed at 2 × amountCad,
// so a 3-way split gives each person 2/3 of that amount. Each investor's stake is returned first, then they share the pool equally.
// In-kind value counts toward each stake.
function grossProfitAt(deal, level) {
  return cents(deal.ticketRevenueAtCapacityCad * level + deal.otherRevenueCad - deal.committedCad)
}

// Gross profit at each sales level, for the deal summary.
export function dealLevels(deal) {
  return SALES_LEVELS.map((level) => ({ salesPct: level * 100, grossProfitCad: grossProfitAt(deal, level) }))
}

export function computeOfferScenarios({ deal, amountCad, inKindCad = 0 }) {
  const totalCapitalCad = cents(amountCad * 2)
  const scenarios = SALES_LEVELS.map((level) => {
    const ticketRevenueCad = cents(deal.ticketRevenueAtCapacityCad * level)
    const grossProfitCad = grossProfitAt(deal, level)
    const poolCad = cents(INVESTOR_PROFIT_SHARE * Math.max(0, grossProfitCad))
    const splits = SPLIT_COUNTS.map((ways) => {
      const stakeCad = cents(totalCapitalCad / ways)
      const inKind = Math.min(cents(inKindCad), stakeCad)
      const payoutCad = cents(stakeCad + poolCad / ways)
      return {
        ways,
        stakeCad,
        inKindCad: inKind,
        cashDueCad: cents(stakeCad - inKind),
        payoutCad,
        profitCad: cents(payoutCad - stakeCad),
      }
    })
    return { salesPct: level * 100, ticketRevenueCad, grossProfitCad, poolCad, splits }
  })
  return { totalCapitalCad, scenarios }
}

// Validates an offer from the admin form. Returns { value } or { error }.
export function validateOffer(input) {
  const name = typeof input?.name === 'string' ? input.name.trim().slice(0, 80) : ''
  if (!name) return { error: 'A name is required.' }

  const email = safeEmail(input?.email)
  if (email && !emailPattern.test(email)) return { error: 'Enter a valid email, or leave it blank to send the link yourself.' }

  const amountCad = Number(input?.amountCad)
  if (!Number.isFinite(amountCad) || amountCad <= 0 || amountCad > MAX_AMOUNT_CAD) {
    return { error: `Stake must be between $0.01 and $${MAX_AMOUNT_CAD.toLocaleString('en-CA')}.` }
  }

  const inKindCad = input?.inKindCad === undefined || input.inKindCad === '' ? 0 : Number(input.inKindCad)
  if (!Number.isFinite(inKindCad) || inKindCad < 0 || inKindCad > amountCad * 2) {
    return { error: 'In-kind value must be zero or more and no more than the total capital.' }
  }

  const inKindNote = typeof input?.inKindNote === 'string' ? input.inKindNote.trim().slice(0, 120) : ''
  const showBreakdown = input?.showBreakdown === true
  return { value: { name, email, amountCad: cents(amountCad), inKindCad: cents(inKindCad), inKindNote, showBreakdown } }
}

// Group totals only, so investors see where costs go without individual DJ or crew fees.
export function breakdownFromBudget(budget) {
  return {
    revenue: { ticketsCad: budget.revenue.ticketsCad, otherCad: budget.revenue.otherCad, totalCad: budget.revenue.totalCad },
    djsCad: budget.djs.committedCad,
    crewCad: budget.crew.committedCad,
    expenses: Object.entries(budget.categories).map(([category, value]) => ({ category, committedCad: value.committedCad })),
    committedCad: budget.totals.committedCad,
    netCad: budget.totals.netCad,
  }
}

export const IN_KIND_TYPES = ['speaker_rig', 'lights', 'other']
const MAX_IN_KIND_ITEMS = 10

// The investor chooses gear or services and the CAD value of each. In-kind can't exceed the 2-way stake, and cash covers the rest,
// so the investor must confirm they will pay the remainder in cash before accepting.
export function validateInKind(items, amountCad, cashRemainderConfirmed) {
  if (cashRemainderConfirmed !== true) return { error: 'Confirm that you will cover the remaining amount in cash.' }
  const list = items === undefined || items === null ? [] : items
  if (!Array.isArray(list) || list.length > MAX_IN_KIND_ITEMS) return { error: 'The in-kind items are not valid.' }
  const inKindItems = []
  for (const item of list) {
    const valueCad = Number(item?.valueCad)
    if (!IN_KIND_TYPES.includes(item?.type) || !Number.isFinite(valueCad) || valueCad <= 0 || valueCad > MAX_AMOUNT_CAD) {
      return { error: 'Each in-kind item needs a type and a value above zero.' }
    }
    const description = typeof item.description === 'string' ? item.description.trim().slice(0, 120) : ''
    if (item.type === 'other' && !description) return { error: 'Describe the other in-kind item.' }
    inKindItems.push({ type: item.type, description, valueCad: cents(valueCad) })
  }
  const inKindCad = cents(inKindItems.reduce((sum, item) => sum + item.valueCad, 0))
  if (inKindCad > amountCad) return { error: 'The in-kind value cannot be more than your stake.' }
  return { value: { inKindItems, inKindCad } }
}

export function newToken() {
  return Array.from(randomBytes(20), (byte) => alphabet[byte % alphabet.length]).join('')
}

function offerView(offer, deal) {
  const { totalCapitalCad, scenarios } = computeOfferScenarios({ deal, amountCad: offer.amountCad, inKindCad: offer.inKindCad })
  return {
    token: offer.token,
    name: offer.name,
    email: offer.email,
    amountCad: offer.amountCad,
    inKindCad: offer.inKindCad,
    inKindNote: offer.inKindNote,
    inKindItems: offer.inKindItems ?? [],
    agreementVersion: INVESTOR_AGREEMENT_VERSION,
    showBreakdown: offer.showBreakdown === true,
    status: offer.status,
    totalCapitalCad,
    scenarios,
  }
}

export function createInvestorHandlers({ repo, loadBudget, ladder, capacity, isAdmin, sendOffer, siteUrl, logError }) {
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

  // Returns the offer only when the email matches, so a token alone reveals nothing.
  async function loadForEmail(token, email) {
    if (!tokenPattern.test(token)) return null
    const offer = await repo.get(token)
    if (!offer || !offer.email || offer.email !== email) return null
    return offer
  }

  async function currentBudget() {
    const budget = await loadBudget()
    return { budget, deal: dealFromBudget({ budget, ladder, capacity }) }
  }

  return {
    async report(req, res) {
      if (!(await requireAdmin(req, res, 'GET'))) return
      try {
        const [{ deal }, offers] = await Promise.all([currentBudget(), repo.list()])
        return res.status(200).json({
          deal: { ...deal, levels: dealLevels(deal) },
          offers: offers.map((offer) => ({ ...offerView(offer, deal), offerUrl: `${siteUrl}/bash/investor/${offer.token}` })),
        })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not build investor offers.')
      }
    },

    async update(req, res) {
      if (!(await requireAdmin(req, res, 'POST'))) return
      const action = req.body?.action
      try {
        if (action === 'create') {
          const result = validateOffer(req.body)
          if (result.error) return fail(res, 400, result.error)
          const token = newToken()
          await repo.create(token, { ...result.value, status: 'pending', createdAt: new Date().toISOString() })
          const offerUrl = `${siteUrl}/bash/investor/${token}`
          let emailSent = false
          if (result.value.email && req.body?.sendOffer === true) {
            try {
              emailSent = (await sendOffer({ name: result.value.name, email: result.value.email, offerUrl })) !== false
            } catch (error) {
              logError(error)
            }
          }
          return res.status(200).json({ token, offerUrl, emailSent })
        }

        const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
        if (!tokenPattern.test(token)) return fail(res, 400, 'A valid offer token is required.')

        if (action === 'remove') {
          const removed = await repo.remove(token)
          return removed ? res.status(200).json({ ok: true }) : fail(res, 404, 'Offer not found.')
        }

        if (action === 'setBreakdown') {
          if (typeof req.body?.showBreakdown !== 'boolean') return fail(res, 400, 'showBreakdown must be true or false.')
          const updated = await repo.setBreakdown(token, req.body.showBreakdown)
          return updated ? res.status(200).json({ ok: true }) : fail(res, 404, 'Offer not found.')
        }

        if (action === 'setStatus') {
          const status = req.body?.status
          if (!['pending', 'accepted', 'declined'].includes(status)) return fail(res, 400, 'Status must be pending, accepted or declined.')
          const updated = await repo.setStatus(token, status)
          return updated ? res.status(200).json({ ok: true }) : fail(res, 404, 'Offer not found.')
        }

        return fail(res, 400, 'Unknown investor action.')
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not update investor offers.')
      }
    },

    // Public: the investor sees only their own offer and the scenarios for it, not other investors or expense detail.
    async view(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
      try {
        const offer = await loadForEmail(token, safeEmail(req.body?.email))
        if (!offer) return fail(res, 404, offerNotFound)
        const { budget, deal } = await currentBudget()
        const { totalCapitalCad, scenarios } = computeOfferScenarios({ deal, amountCad: offer.amountCad })
        return res.status(200).json({
          name: offer.name,
          amountCad: offer.amountCad,
          status: offer.status,
          inKindItems: offer.inKindItems ?? [],
          agreementVersion: INVESTOR_AGREEMENT_VERSION,
          profitSharePct: deal.profitSharePct,
          capacity: deal.capacity,
          totalCapitalCad,
          scenarios,
          breakdown: offer.showBreakdown === true ? breakdownFromBudget(budget) : null,
        })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not load this offer.')
      }
    },

    async respond(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : ''
      const response = req.body?.response
      if (response !== 'accepted' && response !== 'declined') return fail(res, 400, 'Response must be accepted or declined.')
      try {
        const offer = await loadForEmail(token, safeEmail(req.body?.email))
        if (!offer) return fail(res, 404, offerNotFound)
        let extra = {}
        if (response === 'accepted') {
          if (req.body?.agreementAccepted !== true) return fail(res, 400, 'Confirm that you have read and agree to the agreement.')
          const inKind = validateInKind(req.body?.inKindItems, offer.amountCad, req.body?.cashRemainderConfirmed)
          if (inKind.error) return fail(res, 400, inKind.error)
          extra = { ...inKind.value, agreementVersion: INVESTOR_AGREEMENT_VERSION }
        }
        await repo.setStatus(token, response, extra)
        return res.status(200).json({ ok: true, status: response })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not record your response.')
      }
    },
  }
}
