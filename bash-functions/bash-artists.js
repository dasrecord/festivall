import { randomInt } from 'node:crypto'
import { ARTIST_TERMS } from './bash-pricing.js'
import { ARTIST_AGREEMENT_VERSION } from './bash-agreements.js'

// No look-alike characters (0/o, 1/l/i), so codes survive being read aloud or typed from a screen.
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
const codePattern = /^[a-z0-9]{5}$/
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const offerNotFound = 'We could not find that offer. Check the email address it was sent to.'

export function createArtistCode(random = randomInt) {
  let code = ''
  for (let i = 0; i < 5; i += 1) code += CODE_ALPHABET[random(CODE_ALPHABET.length)]
  return code
}

const cents = (value) => Math.round(value * 100) / 100

// Commission is paid on every DJ-attributed ticket. The base fee is paid only once the DJ has performed.
export function computePayouts({
  artists,
  orders,
  basePayoutCad = ARTIST_TERMS.basePayoutCad,
  commissionPerTicketCad = ARTIST_TERMS.commissionPerTicketCad,
}) {
  const rows = artists
    .filter((artist) => artist.status === 'signed')
    .map((artist) => {
      const mine = orders.filter((order) => order.promoCode === artist.code)
      const tickets = mine.length
      const commissionCad = cents(tickets * commissionPerTicketCad)
      const performedBaseCad = artist.performed ? (artist.basePayoutCad ?? basePayoutCad) : 0
      return {
        code: artist.code,
        role: artist.role ?? 'dj',
        crewRole: artist.crewRole ?? '',
        name: artist.name,
        actName: artist.actName ?? '',
        performed: artist.performed === true,
        tickets,
        revenueCad: cents(mine.reduce((sum, order) => sum + (order.baseCad || 0), 0)),
        commissionCad,
        basePayoutCad: performedBaseCad,
        payoutCad: cents(performedBaseCad + commissionCad),
      }
    })

  return {
    totalTickets: orders.length,
    totalRevenueCad: cents(orders.reduce((sum, order) => sum + (order.baseCad || 0), 0)),
    artists: rows,
  }
}

const offerView = (code, artist, commissionPerTicketCad) => ({
  code,
  role: artist.role ?? 'dj',
  crewRole: artist.crewRole ?? '',
  name: artist.name,
  actName: artist.actName ?? '',
  status: artist.status,
  basePayoutCad: artist.basePayoutCad ?? ARTIST_TERMS.basePayoutCad,
  commissionPerTicketCad,
  buyerDiscountCad: ARTIST_TERMS.buyerDiscountCad,
  agreementVersion: ARTIST_AGREEMENT_VERSION,
})


// Public lineup: signed DJs only, shown by stage name. Crew and every other field stay private.
export function publicLineup(artists) {
  return artists
    .filter((artist) => artist.status === 'signed' && (artist.role ?? 'dj') !== 'crew')
    .map((artist) => (artist.actName || artist.name || '').trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
}

export function createArtistHandlers({
  repo,
  makeCode = () => createArtistCode(),
  reunionCodeTaken,
  siteUrl,
  isAdmin,
  sendOffer,
  now = () => new Date(),
  logError,
  commissionPerTicketCad = ARTIST_TERMS.commissionPerTicketCad,
}) {
  const fail = (res, status, error) => res.status(status).json({ error })
  const safeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '')
  const promoUrl = (code) => `${siteUrl}/bash/tickets?code=${code}`

  // Returns the artist only when the email matches the invite, so a code alone reveals nothing.
  async function loadForEmail(code, email) {
    if (!codePattern.test(code)) return null
    const artist = await repo.get(code)
    if (!artist || safeEmail(artist.email) !== email) return null
    return artist
  }

  async function requireAdmin(req, res) {
    if (await isAdmin(req)) return true
    fail(res, 401, 'Not authorized.')
    return false
  }

  return {
    async invite(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      if (!(await requireAdmin(req, res))) return
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
      const email = safeEmail(req.body?.email)
      const actName = typeof req.body?.actName === 'string' ? req.body.actName.trim() : ''
      if (!name || !emailPattern.test(email)) return fail(res, 400, 'Name and a valid email are required.')

      const role = req.body?.role === 'crew' ? 'crew' : 'dj'
      const crewRole = typeof req.body?.crewRole === 'string' ? req.body.crewRole.trim().slice(0, 60) : ''
      let basePayoutCad = ARTIST_TERMS.basePayoutCad
      if (role === 'crew') {
        basePayoutCad = Number(req.body?.basePayoutCad)
        if (!crewRole || !Number.isFinite(basePayoutCad) || basePayoutCad < 0 || basePayoutCad > 1000) {
          return fail(res, 400, 'Crew invites need a role and a base fee between $0 and $1,000.')
        }
        basePayoutCad = cents(basePayoutCad)
      }

      try {
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const code = makeCode()
          if (await reunionCodeTaken(code)) continue
          const created = await repo.createIfAbsent(code, {
            code,
            role,
            crewRole,
            basePayoutCad,
            name,
            actName,
            email,
            status: 'invited',
            performed: false,
            createdAt: now(),
          })
          if (created) {
            const offerUrl = `${siteUrl}/bash/artist/${code}`
            // Email is optional and best-effort: the invite already exists, so the admin still gets the link.
            let emailSent = false
            if (req.body?.sendOffer === true && sendOffer) {
              try {
                const roleLabel = role === 'crew' ? crewRole : 'DJ'
                const sent = await sendOffer({ name, email, roleLabel, offerUrl })
                emailSent = sent !== false
              } catch (error) {
                logError(error)
              }
            }
            return res.status(200).json({ code, offerUrl, emailSent })
          }
        }
        return fail(res, 503, 'Could not generate a unique code. Try again.')
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not create the invite.')
      }
    },

    async offer(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toLowerCase() : ''
      const artist = await loadForEmail(code, safeEmail(req.body?.email))
      if (!artist) return fail(res, 404, offerNotFound)
      return res.status(200).json({
        ...offerView(code, artist, commissionPerTicketCad),
        promoUrl: artist.status === 'signed' ? promoUrl(code) : null,
      })
    },

    async sign(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toLowerCase() : ''
      const email = safeEmail(req.body?.email)
      const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : ''
      if (req.body?.agree !== true) return fail(res, 400, 'Please confirm you have read and agree to the terms.')
      if (signature.length < 3) return fail(res, 400, 'Type your full name to sign.')

      try {
        const artist = await loadForEmail(code, email)
        if (!artist) return fail(res, 404, offerNotFound)

        const result = await repo.sign(code, {
          signature,
          signedAt: now(),
          agreementVersion: ARTIST_AGREEMENT_VERSION,
          passOrder: { name: artist.name, email, tierLabel: artist.role === 'crew' ? 'Crew pass' : 'Artist pass' },
        })
        if (result.status === 'not_found') return fail(res, 404, offerNotFound)
        return res.status(200).json({
          ...offerView(code, { ...artist, status: 'signed' }, commissionPerTicketCad),
          promoUrl: promoUrl(code),
          passOrderId: result.passOrderId,
        })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not save your signature. Please try again.')
      }
    },

    async perform(req, res) {
      if (req.method !== 'POST') return fail(res, 405, 'Method not allowed')
      if (!(await requireAdmin(req, res))) return
      const code = typeof req.body?.code === 'string' ? req.body.code.trim().toLowerCase() : ''
      if (!codePattern.test(code) || typeof req.body?.performed !== 'boolean') {
        return fail(res, 400, 'A valid code and performed (true or false) are required.')
      }
      try {
        const found = await repo.setPerformed(code, req.body.performed)
        if (!found) return fail(res, 404, 'No DJ with that code.')
        return res.status(200).json({ code, performed: req.body.performed })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not update the DJ.')
      }
    },

    async lineup(req, res) {
      if (req.method !== 'GET') return fail(res, 405, 'Method not allowed')
      try {
        return res.status(200).json({ artists: publicLineup(await repo.listArtists()) })
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not load the lineup.')
      }
    },

    async payouts(req, res) {
      if (req.method !== 'GET') return fail(res, 405, 'Method not allowed')
      if (!(await requireAdmin(req, res))) return
      try {
        const [artists, orders] = await Promise.all([repo.listArtists(), repo.listPaidTicketOrders()])
        return res.status(200).json(computePayouts({ artists, orders, commissionPerTicketCad }))
      } catch (error) {
        logError(error)
        return fail(res, 500, 'Could not build the payout report.')
      }
    },
  }
}
