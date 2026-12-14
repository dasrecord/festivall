import Stripe from 'stripe'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { createBashCheckoutHandler, createBashWebhookHandler } from './bash-handler.js'
import { createArtistHandlers, tokenMatches } from './bash-artists.js'
import { createArtistRepo, createBashStore, createPromoLookup, createReunionCodeTaken } from './bash-store.js'

const app = initializeApp()
const reunionProject = defineString('REUNION_PROJECT_ID', { default: 'reunionfestivall' })
const siteUrl = defineString('SITE_URL', { default: 'https://festivall.ca' })
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY')
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET')
const adminToken = defineSecret('BASH_ADMIN_TOKEN')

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

const logError = (error) => console.error('Bash request failed:', error)
const bashDb = () => getFirestore(app)
const store = createBashStore({ getDb: bashDb })
const artistRepo = createArtistRepo({ getDb: bashDb })
const reunionCodeTaken = createReunionCodeTaken({ getReunionDb: reunionFirestore })
const artistHandlers = (isAdmin) =>
  createArtistHandlers({
    repo: artistRepo,
    reunionCodeTaken,
    siteUrl: siteUrl.value(),
    isAdmin,
    logError,
  })
const isAdminRequest = (req) => tokenMatches(req.get('x-admin-token'), adminToken.value())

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
