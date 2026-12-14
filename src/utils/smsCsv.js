import Papa from 'papaparse'
import { normalizePhone } from '../../functions/sms-policy.js'

export const MAX_CSV_BYTES = 5 * 1024 * 1024
export const MAX_CSV_ROWS = 5000

export function parseSmsCsv(content, delimiter = '') {
  if (new TextEncoder().encode(content).length > MAX_CSV_BYTES)
    throw new Error('CSV must be at most 5 MiB.')
  if (delimiter && ![',', ';', '\t', '|'].includes(delimiter))
    throw new Error('Select comma, semicolon, tab, or pipe.')
  /** @type {import('papaparse').ParseResult<string[]>} */
  const result = Papa.parse(content.replace(/^\uFEFF/, ''), {
    delimiter,
    skipEmptyLines: 'greedy',
    preview: MAX_CSV_ROWS + 2
  })
  const errors = result.errors.filter((e) => e.code !== 'UndetectableDelimiter')
  if (errors.length) throw new Error(`CSV row ${(errors[0].row ?? 0) + 1}: ${errors[0].message}`)
  if (!result.data.length) throw new Error('The CSV is empty.')
  if (result.meta.truncated || result.data.length > MAX_CSV_ROWS + 1)
    throw new Error(
      `CSV supports up to ${MAX_CSV_ROWS.toLocaleString('en')} contacts. Split larger files.`
    )
  return { rows: result.data, delimiter: result.meta.delimiter }
}

/**
 * Suggests layout defaults from the data. The operator can still change every choice.
 * @param {string[][]} rows
 * @param {string} country
 */
export function detectSmsCsvLayout(rows, country = 'CA') {
  const width = Math.max(0, ...rows.map((r) => r.length))
  const phoneCounts = Array.from({ length: width }, (_, col) =>
    rows.filter((r) => normalizePhone(r[col] || '', country)).length
  )
  const phoneColumn = phoneCounts.reduce(
    (best, count, col) => (count > 0 && count > (phoneCounts[best] ?? 0) ? col : best),
    -1
  )
  const firstRowHasPhone = rows[0]?.some((cell) => normalizePhone(cell || '', country))
  const hasHeader = !firstRowHasPhone && rows.length > 1
  const nameColumn = Array.from({ length: width }, (_, col) => col).find(
    (col) =>
      col !== phoneColumn &&
      rows.some((r) => /[a-z]/i.test(r[col] || '') && !/\d/.test(r[col] || ''))
  )
  return { hasHeader, phoneColumn, nameColumn: nameColumn ?? -1 }
}

/**
 * @param {import('./smsApi').SmsCandidate[]} candidates
 * @param {import('./smsApi').SmsContact[]} contacts
 * @param {string} country
 */
export function reviewSmsCandidates(candidates, contacts, country) {
  const seen = new Set()
  const existing = new Map(contacts.map((c) => [c.phone, c]))
  const withdrawals = new Set(
    candidates
      .filter((c) => c.consent.status === 'withdrawn')
      .map((c) => normalizePhone(c.phone, country))
      .filter(Boolean)
  )
  return candidates.map((input) => {
    const phone = normalizePhone(input.phone, country)
    const known = phone ? existing.get(phone) : undefined
    const duplicate = !!phone && seen.has(phone)
    if (phone) seen.add(phone)
    // A later duplicate STOP must suppress the first imported row too.
    /** @type {import('./smsApi').SmsCandidate} */
    const candidate = withdrawals.has(phone)
      ? {
          ...input,
          consent: {
            status: 'withdrawn',
            evidence: 'Withdrawal found in this import.',
            consentedAt: ''
          }
        }
      : input
    const suppressed =
      !!known?.suppressed ||
      known?.consent.status === 'withdrawn' ||
      candidate.consent.status === 'withdrawn'
    return {
      candidate,
      phone,
      duplicate,
      known,
      suppressed,
      issue: !phone
        ? 'Invalid number'
        : duplicate
          ? 'Duplicate in file (skipped)'
          : suppressed
            ? 'Suppressed; will remain opted out'
            : known
              ? 'Merge existing contact'
              : candidate.consent.status !== 'express'
                ? 'Consent unknown; not sendable'
                : 'Ready for import'
    }
  })
}
