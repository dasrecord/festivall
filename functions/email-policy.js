import { createHash } from 'node:crypto'
import { isValidEmail } from './email-address.js'

export class EmailDeskError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export const EMAIL_PURPOSES = ['artist-outreach', 'promotion']

function text(value, label, max, required = true) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new EmailDeskError(
      `${label} must be ${required ? 'non-empty and ' : ''}at most ${max} characters.`
    )
  return value.trim()
}

export function normalizeEmail(value) {
  const email = text(value, 'Email address', 254).toLowerCase()
  if (!isValidEmail(email)) throw new EmailDeskError('Enter one valid email address.')
  return email
}

export function emailKey(email) {
  return createHash('sha256').update(email).digest('hex')
}

export function validateEmailContact(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new EmailDeskError('Contact must be an object.')
  const email = normalizeEmail(input.email)
  const name = text(input.name ?? '', 'Name', 160, false)
  const source = text(input.source, 'Source', 100)
  if (!EMAIL_PURPOSES.includes(input.purpose)) throw new EmailDeskError('Select a valid purpose.')
  if (!['unknown', 'express', 'withdrawn'].includes(input.consent?.status))
    throw new EmailDeskError('Select an email consent status.')
  const evidence = text(input.consent.evidence ?? '', 'Consent evidence', 1000, false)
  if (input.consent.status === 'express' && !evidence)
    throw new EmailDeskError('Express email consent requires purpose-specific evidence.')
  return {
    email,
    name,
    source,
    purpose: input.purpose,
    consent: { status: input.consent.status, evidence }
  }
}

export function validateEmailPreview(input) {
  if (!input || !EMAIL_PURPOSES.includes(input.purpose))
    throw new EmailDeskError('Select a valid purpose.')
  if (
    !Array.isArray(input.contactIds) ||
    !input.contactIds.length ||
    input.contactIds.length > 5000 ||
    input.contactIds.some((id) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
  )
    throw new EmailDeskError('Select between 1 and 5,000 valid contacts.')
  const subject = text(input.subject, 'Subject', 200)
  if (/[\r\n]/.test(subject)) throw new EmailDeskError('Subject must be a single line.')
  const body = text(input.body, 'Message', 10000)
  return { purpose: input.purpose, contactIds: [...new Set(input.contactIds)], subject, body }
}

export function planEmailPreview(input, contacts, suppressedIds) {
  const byId = new Map(contacts.map((contact) => [contact.id, contact]))
  const recipients = []
  const excluded = []
  for (const id of input.contactIds) {
    const contact = byId.get(id)
    const reason = !contact
      ? 'Contact not found'
      : suppressedIds.has(id) || contact.suppressed
        ? 'Unsubscribed'
        : contact.consents?.[input.purpose]?.status !== 'express'
          ? 'No documented consent for this purpose'
          : ''
    if (reason) excluded.push({ id, reason })
    else recipients.push({ id, email: contact.email, name: contact.name })
  }
  return { ...input, recipients, excluded, liveEnabled: false }
}
