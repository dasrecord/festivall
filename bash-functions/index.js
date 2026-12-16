import Stripe from 'stripe'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { createBashCheckoutHandler, createBashWebhookHandler } from './bash-handler.js'
import { createHuntHandlers, createHuntRepo } from './bash-hunt.js'
import { createArtistHandlers } from './bash-artists.js'
import { computeBudget, createBudgetHandlers } from './bash-budget.js'
import { createBashEmailer } from './bash-email.js'
import { createInvestorHandlers } from './bash-investors.js'
import { BASH_CAPACITY, BASH_PRICE_LADDER } from './bash-pricing.js'
import { createTicketHandler } from './bash-ticket.js'
import { createDoorHandlers } from './bash-door.js'
import { createArtistRepo, createBashStore, createBudgetRepo, createInvestorRepo, createPromoLookup, createReunionCodeTaken } from './bash-store.js'
import { createReunionCodeLookup } from './bash-reunion-lookup.js'

// Mirrors `roles` in src/config/theBashConfig.js. Only these Firebase Auth users can manage DJs and payouts.
const BASH_ADMIN_UIDS = [
  'dAqoRFRNBGS8gXJ9gGAOMmIMIuO2',
  'OseGteI8YXguwd71w31xGY1kzQc2',
  'x5meq4OygGdl5Mbty91nXVFCZHI2',
]

const app = initializeApp()
const reunionLookupUrl = defineString('REUNION_LOOKUP_URL', {
  default: 'https://us-central1-festivall-6969.cloudfunctions.net/reunionCodeLookup',
})
const festivallAuthProject = defineString('FESTIVALL_AUTH_PROJECT_ID', { default: 'festivall-6969' })
const siteUrl = defineString('SITE_URL', { default: 'https://festivall.ca' })
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY')
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET')
const reunionLookupSecret = defineSecret('REUNION_LOOKUP_SECRET')
const bashEmailEnabled = defineBoolean('BASH_EMAIL_ENABLED', { default: false })
const artistCommissionCad = defineString('ARTIST_COMMISSION_CAD', { default: '3' })

const allowedOrigins = ['https://festivall.ca', 'http://localhost:5173']

let stripeClient
function stripe() {
  if (!stripeClient) stripeClient = new Stripe(stripeSecretKey.value())
  return stripeClient
}

const isReunionCode = createReunionCodeLookup({
  getUrl: () => reunionLookupUrl.value(),
  getSecret: () => reunionLookupSecret.value(),
})

// Firebase Auth lives in festivall-6969, so ID tokens are verified against that project.
let authApp
function festivallAuth() {
  if (!authApp) authApp = initializeApp({ projectId: festivallAuthProject.value() }, 'festivall-auth')
  return getAuth(authApp)
}

const logError = (error) => console.error('Bash request failed:', error)
const bashDb = () => getFirestore(app)
const store = createBashStore({ getDb: bashDb })
const artistRepo = createArtistRepo({ getDb: bashDb })
const huntHandlers = () => createHuntHandlers({ repo: createHuntRepo({ getDb: bashDb }) })
const budgetRepo = createBudgetRepo({ getDb: bashDb })
const investorRepo = createInvestorRepo({ getDb: bashDb })
const reunionCodeTaken = createReunionCodeTaken({ isReunionCode })
const commissionCad = () => {
  const value = Number(artistCommissionCad.value())
  if (!Number.isFinite(value) || value < 0) throw new Error('ARTIST_COMMISSION_CAD must be a non-negative number')
  return value
}
const artistHandlers = () =>
  createArtistHandlers({
    repo: artistRepo,
    reunionCodeTaken,
    siteUrl: siteUrl.value(),
    isAdmin: isAdminRequest,
    sendOffer: (offer) => bashEmailer.offer(offer),
    commissionPerTicketCad: commissionCad(),
    logError,
  })
const ticketHandlers = () => createTicketHandler({ getTicket: (id) => store.getTicket(id) })
const doorHandlers = () => createDoorHandlers({ store, isAdmin: isAdminRequest })
const budgetHandlers = () =>
  createBudgetHandlers({
    artistRepo,
    budgetRepo,
    isAdmin: isAdminRequest,
    commissionPerTicketCad: commissionCad(),
    logError,
  })
// Same inputs as the budget page, so investor scenarios always match the budget numbers.
const loadBudget = async () => {
  const [artists, orders, items] = await Promise.all([
    artistRepo.listArtists(),
    budgetRepo.listPaidOrders(),
    budgetRepo.listItems(),
  ])
  return computeBudget({ artists, orders, items, commissionPerTicketCad: commissionCad() })
}
const investorHandlers = () =>
  createInvestorHandlers({
    repo: investorRepo,
    loadBudget,
    ladder: BASH_PRICE_LADDER,
    capacity: BASH_CAPACITY,
    isAdmin: isAdminRequest,
    sendOffer: (offer) => bashEmailer.investorOffer(offer),
    siteUrl: siteUrl.value(),
    logError,
  })

// Mirrors functions/relay.js: sends to the Vercel relay, skipped unless BASH_EMAIL_ENABLED is true.
const RELAY_BASE = 'https://relayproxy.vercel.app'
const postRelay = async (path, body) => {
  if (!bashEmailEnabled.value()) {
    console.log(`Bash email disabled; skipped relay ${path}`)
    return false
  }
  const response = await fetch(`${RELAY_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Relay ${path} responded ${response.status}`)
  return true
}
const bashEmailer = createBashEmailer({ postRelay })

async function isAdminRequest(req) {
  const header = req.get('authorization') || ''
  const match = /^Bearer (.+)$/.exec(header)
  if (!match) return false
  try {
    const decoded = await festivallAuth().verifyIdToken(match[1])
    return BASH_ADMIN_UIDS.includes(decoded.uid)
  } catch {
    return false
  }
}

export const bashCheckout = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins, secrets: [stripeSecretKey, reunionLookupSecret] },
  createBashCheckoutHandler({
    store,
    findPromoCode: createPromoLookup({ getDb: bashDb, isReunionCode }),
    createSession: (params) => stripe().checkout.sessions.create(params),
    getSiteUrl: () => siteUrl.value(),
    logError
  })
)

export const bashWebhook = onRequest(
  { region: 'us-central1', invoker: 'public', secrets: [stripeSecretKey, stripeWebhookSecret] },
  createBashWebhookHandler({
    constructEvent: (body, signature) => stripe().webhooks.constructEvent(body, signature, stripeWebhookSecret.value()),
    store,
    onPaid: async ({ orderId, email, name }) => {
      if (!email) return
      const ticket = await store.getTicket(orderId)
      await bashEmailer.ticket({
        name: name || 'there',
        email,
        tierLabel: ticket?.tierLabel ?? 'ticket',
        ticketUrl: `${siteUrl.value()}/bash/ticket/${orderId}`,
      })
    },
    logError
  })
)

export const bashArtistOffer = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => artistHandlers().offer(req, res)
)

export const bashArtistSign = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => artistHandlers().sign(req, res)
)

export const bashArtistInvite = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins, secrets: [reunionLookupSecret] },
  (req, res) => artistHandlers().invite(req, res)
)

export const bashArtistPerform = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => artistHandlers().perform(req, res)
)

export const bashArtistPayouts = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => artistHandlers().payouts(req, res)
)

export const bashLineup = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => artistHandlers().lineup(req, res)
)

export const bashHuntCode = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => huntHandlers().code(req, res)
)

export const bashHuntSubmit = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => huntHandlers().submit(req, res)
)

export const bashHuntLeaderboard = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => huntHandlers().leaderboard(req, res)
)

export const bashBudget = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => budgetHandlers().report(req, res)
)

export const bashBudgetUpdate = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => budgetHandlers().update(req, res)
)

export const bashInvestors = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => investorHandlers().report(req, res)
)

export const bashInvestorUpdate = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => investorHandlers().update(req, res)
)

export const bashInvestorView = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => investorHandlers().view(req, res)
)

export const bashInvestorRespond = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => investorHandlers().respond(req, res)
)

export const bashTicket = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => ticketHandlers().ticket(req, res)
)

export const bashDoorLookup = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => doorHandlers().lookup(req, res)
)

export const bashDoorCheckIn = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => doorHandlers().checkIn(req, res)
)

export const bashDoorRedeemDrink = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => doorHandlers().redeemDrink(req, res)
)
