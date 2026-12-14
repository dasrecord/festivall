import Stripe from 'stripe'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { createBashCheckoutHandler, createBashWebhookHandler } from './bash-handler.js'
import { createBashStore, createReunionCodeLookup } from './bash-store.js'

const app = initializeApp()
const reunionProject = defineString('REUNION_PROJECT_ID', { default: 'reunionfestivall' })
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

const logError = (error) => console.error('Bash request failed:', error)
const store = createBashStore({ getDb: () => getFirestore(app) })

export const bashCheckout = onRequest(
  { region: 'us-central1', invoker: 'public', cors: allowedOrigins, secrets: [stripeSecretKey] },
  createBashCheckoutHandler({
    store,
    findReunionCode: createReunionCodeLookup({ getReunionDb: reunionFirestore }),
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
