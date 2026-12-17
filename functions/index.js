import { readFileSync } from 'node:fs'
import process from 'node:process'
import Stripe from 'stripe'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { defineBoolean, defineSecret, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { REUNION_ADMIN_UIDS } from './admin-uids.js'
import { signAdminLiveInput } from './admin-live-signature.js'
import { createAdminLiveHandler } from './admin-live-handler.js'
import { createShortLinksHandler } from './short-links-handler.js'
import { createLivestreamHandler } from './livestream-handler.js'
import { createLivestreamStore } from './livestream-store.js'
import { createWeddingDraftHandler } from './wedding-drafts.js'
import { createWeddingDraftStore } from './wedding-draft-store.js'
import { createStripeCheckoutHandler, createStripeWebhookHandler } from './stripe-handler.js'
import { createStripeStore } from './stripe-store.js'
import { createReunionNotifier } from './reunion-notifications.js'
import { createPostRelay } from './relay.js'
import { createReunionCodeLookupHandler } from './reunion-code-lookup.js'

const app = initializeApp()
const festivallProject = defineString('FESTIVALL_AUTH_PROJECT_ID', { default: 'festivall-6969' })
const reunionProject = defineString('REUNION_PROJECT_ID')
const siteUrl = defineString('SITE_URL', { default: 'https://festivall.ca' })
const stripeSecretKey = defineSecret('STRIPE_SECRET_KEY')
const stripeWebhookSecret = defineSecret('STRIPE_WEBHOOK_SECRET')
const reunionLookupSecret = defineSecret('REUNION_LOOKUP_SECRET')
// Off by default so dev and test payments don't post to Slack or send email. Set to true in production.
const notificationsEnabled = defineBoolean('NOTIFICATIONS_ENABLED', { default: false })
const adminSecret = 'LIVE_BRIDGE_ADMIN_SECRET'
const ticketTemplate = readFileSync(new URL('./email-templates/ticket_delivery_template.txt', import.meta.url), 'utf8')

const handleAdminLiveInput = createAdminLiveHandler({
  verifyToken: (token) => getAuth(initializeFestivallAuth()).verifyIdToken(token),
  isAdmin: (uid) => REUNION_ADMIN_UIDS.includes(uid),
  save: async (kind, input, uid) => {
    const ref = getFirestore(app).collection(kind === 'paint' ? 'live_paint' : 'live_inputs').doc()
    const data = { ...input, admin_uid: uid, createdAt: Timestamp.now() }
    data.admin_signature = signAdminLiveInput(process.env[adminSecret], kind, ref.id, data)
    await ref.create(data)
  },
  logError: (error) => console.error('Admin live input failed:', error)
})
export const adminLiveInput = onRequest(
  { cors: true, invoker: 'public', secrets: [adminSecret] },
  handleAdminLiveInput
)

const handleShortLinks = createShortLinksHandler({
  verifyToken: (token) => getAuth(app).verifyIdToken(token),
  isAdmin: (uid) => REUNION_ADMIN_UIDS.includes(uid),
  findLink: async (slug) => {
    const snapshot = await getFirestore(app).collection('short_links').doc(slug).get()
    return snapshot.exists ? snapshot.data() : null
  },
  listLinks: async () => {
    const snapshot = await getFirestore(app)
      .collection('short_links')
      .orderBy('createdAt', 'desc')
      .get()
    return snapshot.docs.map((doc) => ({
      slug: doc.id,
      targetUrl: doc.get('targetUrl'),
      createdAt: doc.get('createdAt')?.toDate?.().toISOString() ?? null
    }))
  },
  createLink: async (slug, targetUrl, uid) => {
    const now = Timestamp.now()
    await getFirestore(app).collection('short_links').doc(slug).create({
      targetUrl,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
      updatedBy: uid
    })
  },
  updateLink: async (slug, targetUrl, uid) => {
    const ref = getFirestore(app).collection('short_links').doc(slug)
    const snapshot = await ref.get()
    if (!snapshot.exists) return false
    await ref.update({ targetUrl, updatedAt: Timestamp.now(), updatedBy: uid })
    return true
  },
  deleteLink: async (slug) => {
    const ref = getFirestore(app).collection('short_links').doc(slug)
    const snapshot = await ref.get()
    if (!snapshot.exists) return false
    await ref.delete()
    return true
  },
  logError: (error) => console.error('Short link request failed:', error)
})

export const shortLinks = onRequest(
  { region: 'us-central1', invoker: 'public' },
  handleShortLinks
)

export const livestreamIntake = onRequest(
  { region: 'us-central1', invoker: 'public' },
  createLivestreamHandler({
    verifyToken: (token) => getAuth(app).verifyIdToken(token),
    isAdmin: (uid) => REUNION_ADMIN_UIDS.includes(uid),
    store: createLivestreamStore(getFirestore(app)),
    logError: (error) => console.error('Livestream intake request failed:', error)
  })
)

export const weddingDrafts = onRequest(
  { region: 'us-central1', invoker: 'public' },
  createWeddingDraftHandler({
    store: createWeddingDraftStore(getFirestore(app)),
    postRelay: (path, body) => postRelay(path, body),
    logError: (error) => console.error('Wedding draft request failed:', error)
  })
)

let reunionApp
function reunionFirestore() {
  if (!reunionApp) reunionApp = initializeApp({ projectId: reunionProject.value() }, 'reunion')
  return getFirestore(reunionApp)
}

let stripeClient
function stripe() {
  if (!stripeClient) stripeClient = new Stripe(stripeSecretKey.value())
  return stripeClient
}

const RELAY_BASE = 'https://relayproxy.vercel.app'
const postRelay = createPostRelay({
  baseUrl: RELAY_BASE,
  isEnabled: () => notificationsEnabled.value()
})

const logStripeError = (error) => console.error('Stripe request failed:', error)
const stripeStore = createStripeStore({ getDb: reunionFirestore })
const notifier = createReunionNotifier({ postRelay, ticketTemplate })

export const stripeCheckout = onRequest(
  { region: 'us-central1', invoker: 'public', secrets: [stripeSecretKey] },
  createStripeCheckoutHandler({
    createSession: (params) => stripe().checkout.sessions.create(params),
    store: stripeStore,
    getSiteUrl: () => siteUrl.value(),
    logError: logStripeError
  })
)

export const stripeWebhook = onRequest(
  { region: 'us-central1', invoker: 'public', secrets: [stripeSecretKey, stripeWebhookSecret] },
  createStripeWebhookHandler({
    constructEvent: (body, signature) => stripe().webhooks.constructEvent(body, signature, stripeWebhookSecret.value()),
    store: stripeStore,
    deliverTicket: notifier.deliverTicket,
    deliverMeal: notifier.deliverMeal,
    logError: logStripeError
  })
)

const handleReunionCodeLookup = createReunionCodeLookupHandler({
  getSecret: () => reunionLookupSecret.value(),
  codeExists: async (code) => (await reunionFirestore().collection('participants_2026').doc(code).get()).exists,
  logError: (error) => console.error('Reunion code lookup failed:', error)
})
export const reunionCodeLookup = onRequest(
  { region: 'us-central1', invoker: 'public', cors: false, secrets: [reunionLookupSecret] },
  handleReunionCodeLookup
)

let authApp
function initializeFestivallAuth() {
  if (!authApp) authApp = initializeApp({ projectId: festivallProject.value() }, 'festivall-auth')
  return authApp
}
