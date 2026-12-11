import process from 'node:process'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { defineBoolean, defineString } from 'firebase-functions/params'
import { onRequest } from 'firebase-functions/v2/https'
import { REUNION_ADMIN_UIDS } from './admin-uids.js'
import { signAdminLiveInput } from './admin-live-signature.js'
import { createAdminLiveHandler } from './admin-live-handler.js'
import { createShortLinksHandler } from './short-links-handler.js'
import { createLivestreamHandler } from './livestream-handler.js'
import { createLivestreamStore } from './livestream-store.js'
import { createSmsStore } from './sms-store.js'
import { createSmsHandler, createSmsHeartbeatHandler } from './sms-handler.js'
import { createSmsWebhookHandler } from './sms-webhook.js'
import { createEmailHandler } from './email-handler.js'
import { createEmailStore } from './email-store.js'

const app = initializeApp()
const festivallProject = defineString('FESTIVALL_AUTH_PROJECT_ID', { default: 'festivall-6969' })
const adminSecret = 'LIVE_BRIDGE_ADMIN_SECRET'
const reunionProject = defineString('SMS_REUNION_PROJECT_ID', { default: 'reunionfestivall' })
const smsDevice = defineString('SMS_GATEWAY_DEVICE_ID', { default: '' })
const smsHeartbeatServiceAccount = defineString('SMS_HEARTBEAT_SERVICE_ACCOUNT', {
  default: 'sms-heartbeat@festivall-6969.iam.gserviceaccount.com'
})
const smsDeskServiceAccount = defineString('SMS_DESK_SERVICE_ACCOUNT', {
  default: 'sms-desk@festivall-6969.iam.gserviceaccount.com'
})
const smsWebhookServiceAccount = defineString('SMS_WEBHOOK_SERVICE_ACCOUNT', {
  default: 'sms-webhook@festivall-6969.iam.gserviceaccount.com'
})
const smsWebhookSecret = 'SMS_WEBHOOK_SIGNING_KEY'
const smsDataApproved = defineBoolean('SMS_DATA_ACCESS_APPROVED', { default: false })
const smsLiveApproved = defineBoolean('SMS_LIVE_SENDING_APPROVED', { default: false })
const emailDataApproved = defineBoolean('EMAIL_DATA_ACCESS_APPROVED', { default: false })
let smsApp
function smsStore() {
  if (!smsApp) smsApp = initializeApp({ projectId: reunionProject.value() }, 'sms-reunion')
  return createSmsStore(getFirestore(smsApp))
}

export const festivallEmailDesk = onRequest(
  { region: 'us-central1', invoker: 'public', maxInstances: 2 },
  createEmailHandler({
    verifyToken: (token) => getAuth(app).verifyIdToken(token, true),
    store: createEmailStore(getFirestore(app)),
    dataReady: () => emailDataApproved.value(),
    logError: (error) => console.error('Email desk request failed:', error)
  })
)

export const reunionSmsDesk = onRequest(
  {
    region: 'us-central1',
    invoker: 'public',
    timeoutSeconds: 300,
    maxInstances: 2,
    serviceAccount: smsDeskServiceAccount
  },
  (req, res) => createSmsHandler({
    verifyToken: (token) => getAuth(initializeFestivallAuth()).verifyIdToken(token, true),
    dataReady: () => smsDataApproved.value(),
    liveReady: () => smsLiveApproved.value(),
    store: smsStore(),
    logError: (error) => console.error('Reunion SMS Desk failed:', error)
  })(req, res)
)

export const reunionSmsWebhook = onRequest(
  {
    region: 'us-central1',
    invoker: 'public',
    secrets: [smsWebhookSecret],
    maxInstances: 2,
    serviceAccount: smsWebhookServiceAccount
  },
  (req, res) => createSmsWebhookHandler({
    store: smsStore(),
    signingKey: () => process.env[smsWebhookSecret],
    dataReady: () => smsDataApproved.value(),
    deviceId: () => smsDevice.value(),
    logError: (error) => console.error('Reunion SMS webhook failed:', error)
  })(req, res)
)

export const reunionSmsWorker = onRequest(
  {
    region: 'us-central1',
    invoker: ['sms-gateway@festivall-6969.iam.gserviceaccount.com'],
    maxInstances: 1,
    serviceAccount: smsHeartbeatServiceAccount
  },
  (req, res) => createSmsHeartbeatHandler({
    store: smsStore(),
    dataReady: () => smsDataApproved.value(),
    liveReady: () => smsLiveApproved.value(),
    logError: (error) => console.error('Reunion SMS worker heartbeat failed:', error)
  })(req, res)
)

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

let authApp
function initializeFestivallAuth() {
  if (!authApp) authApp = initializeApp({ projectId: festivallProject.value() }, 'festivall-auth')
  return authApp
}
