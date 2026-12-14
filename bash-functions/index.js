import Stripe from 'stripe'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { createBashCheckoutHandler, createBashWebhookHandler } from './bash-handler.js'
import { createArtistHandlers } from './bash-artists.js'
import { createTicketHandler } from './bash-ticket.js'
import { createArtistRepo, createBashStore, createPromoLookup, createReunionCodeTaken } from './bash-store.js'

// Mirrors `roles` in src/config/theBashConfig.js. Only these Firebase Auth users can manage DJs and payouts.
const BASH_ADMIN_UIDS = [
  'dAqoRFRNBGS8gXJ9gGAOMmIMIuO2',
  'OseGteI8YXguwd71w31xGY1kzQc2',
  'x5meq4OygGdl5Mbty91nXVFCZHI2',
]

const app = initializeApp()
const reunionProject = defineString('REUNION_PROJECT_ID', { default: 'reunionfestivall' })
const festivallAuthProject = defineString('FESTIVALL_AUTH_PROJECT_ID', { default: 'festivall-6969' })
const siteUrl = defineString('SITE_URL', { default: 'https://festivall.ca' })
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY')
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET')

const allowedOrigins = ['https://festivall.ca', 'http://localhost:5173']

let stripeClient
function stripe() {
  if (!stripeClient) stripeClient = new Stripe(stripeSecretKey.value())
  return stripeClient
}

let reunionApp
function reunionFirestore() {
  if (!reunionApp) reunionApp = initializeApp({ projectId: reunionProject.value() }, 'reunion')
  return getFirestore(reunionApp)
}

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
const reunionCodeTaken = createReunionCodeTaken({ getReunionDb: reunionFirestore })
const artistHandlers = () =>
  createArtistHandlers({
    repo: artistRepo,
    reunionCodeTaken,
    siteUrl: siteUrl.value(),
    isAdmin: isAdminRequest,
    logError,
  })
const ticketHandlers = () => createTicketHandler({ getTicket: (id) => store.getTicket(id) })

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
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins, secrets: [stripeSecretKey] },
  createBashCheckoutHandler({
    store,
    findPromoCode: createPromoLookup({ getDb: bashDb, getReunionDb: reunionFirestore }),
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
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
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

export const bashTicket = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins },
  (req, res) => ticketHandlers().ticket(req, res)
)
