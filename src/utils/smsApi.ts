import { festivall_auth } from '@/firebase'

export interface SmsConsent {
  status: 'unknown' | 'express' | 'withdrawn'
  evidence: string
  consentedAt?: string
}
export interface SmsContact {
  id: string
  phone: string
  name: string
  sources: string[]
  tags: string[]
  timeZone: string
  consent: SmsConsent
  suppressed: boolean
}
export interface SmsCandidate {
  row: number
  name: string
  phone: string
  source: string
  tags: string[]
  timeZone: string
  consent: SmsConsent
  valid?: boolean
}
export interface SmsPacing {
  minDelaySeconds: number
  maxDelaySeconds: number
  maxMessages: number
  maxSegments: number
  windowMinutes: number
  dailyLimit: number
  days: number[]
  startHour: number
  endHour: number
  timeZone: string
}
export interface SmsRecipient {
  id?: string
  contactId: string
  name: string
  phone: string
  message: string
  segments: number
  encoding: string
  batch: number
  variantIndex: number
  status?: string
}
export interface SmsPlan {
  fingerprint: string
  title: string
  contactIds: string[]
  variants: string[]
  footer: string
  pacing: SmsPacing
  batchSize: number
  startsAt: string
  runs: number
  runGapHours: number
  recipients: SmsRecipient[]
  excluded: { id: string; reason: string }[]
  selectedCount: number
  eligibleCount: number
  segmentCount: number
  batchCount: number
  estimatedEarliest: string | null
  estimatedLatest: string | null
  estimatedAt: string
}
export interface SmsCampaign extends Omit<SmsPlan, 'recipients'> {
  id: string
  status: string
  mode: string
  sentCount: number
  failedCount?: number
  skippedCount?: number
  unknownCount?: number
  currentRun?: number
  nextRunAt?: string
  lastSentAt?: string
  pauseReason?: string
  createdAt: string
}
export interface SmsInboxEntry {
  id: string
  phone: string | null
  sender?: string
  message: string
  receivedAt: string
  keyword: string
  status: string
  replyDraft: string
}
interface SmsResponse {
  contacts?: SmsContact[]
  nextCursor?: string | null
  campaigns?: SmsCampaign[]
  campaign?: SmsCampaign
  plan?: SmsPlan
  recipients?: SmsRecipient[]
  candidates?: Omit<SmsCandidate, 'row'>[]
  results?: {
    row: number
    id: string
    action: string
    suppressed: boolean
    nameConflict: boolean
  }[]
  inbox?: SmsInboxEntry[]
  liveEnabled?: boolean
  liveBlockers?: string[]
  worker?: { checkedAt: string; reachable: boolean; gatewayStatus: string; mode: string } | null
  control?: { paused: boolean } | null
  rate?: { day: string; count: number; nextAt: string } | null
  ok?: boolean
  error?: string
}
export class SmsApiError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
  }
}
export async function requestSms(
  path = '',
  method: 'GET' | 'POST' = 'GET',
  body?: object
): Promise<SmsResponse> {
  const user = festivall_auth.currentUser
  if (!user) throw new SmsApiError('Please sign in to use the SMS Desk.', 401)
  const response = await fetch(`/api/reunion-sms${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  })
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new SmsApiError(
      'SMS backend is not deployed. Deploy the functions and Hosting rewrites, or configure SMS_DESK_API_ORIGIN for local development.',
      503
    )
  const result: SmsResponse = await response.json()
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new SmsApiError('Invalid SMS service response.', 502)
  if (!response.ok)
    throw new SmsApiError(
      result.error || `SMS request failed (${response.status}).`,
      response.status
    )
  return result
}
