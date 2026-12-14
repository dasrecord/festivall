import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseSmsCsv, reviewSmsCandidates, detectSmsCsvLayout, MAX_CSV_BYTES } from './smsCsv.js'

test('CSV handles reordered columns, quoted commas, BOM, CRLF and multiline names', () => {
  const { rows } = parseSmsCsv(
    '\uFEFFphone,name,notes\r\n3065550100,"Pat, Example","first\nsecond"\r\n'
  )
  assert.deepEqual(rows, [
    ['phone', 'name', 'notes'],
    ['3065550100', 'Pat, Example', 'first\nsecond']
  ])
})
test('CSV supports alternative delimiters and headerless files', () => {
  assert.deepEqual(parseSmsCsv('Pat;3065550100\nAlex;3065550101', ';').rows[0], [
    'Pat',
    '3065550100'
  ])
  assert.equal(parseSmsCsv('name\tphone\nPat\t3065550100', '\t').delimiter, '\t')
})
test('CSV rejects malformed quotes, empty files, byte limits and excessive rows', () => {
  assert.throws(() => parseSmsCsv('phone,name\n3065550100,"unfinished'), /CSV row/)
  assert.throws(() => parseSmsCsv(' \n\n'), /empty/)
  assert.throws(() => parseSmsCsv('x'.repeat(MAX_CSV_BYTES + 1)), /5 MiB/)
  assert.throws(
    () => parseSmsCsv(Array.from({ length: 5002 }, () => 'Pat,3065550100').join('\n')),
    /5,000/
  )
  assert.equal(
    parseSmsCsv(Array.from({ length: 429 }, () => 'Pat,3065550100').join('\n')).rows.length,
    429
  )
})
test('duplicate withdrawals override earlier consent and shared suppressions cannot be cleared', () => {
  const rows = [
    { row: 1, phone: '3065550100', consent: { status: 'express', evidence: 'Test' } },
    { row: 2, phone: '+13065550100', consent: { status: 'withdrawn' } },
    { row: 3, phone: '3065550101', consent: { status: 'express', evidence: 'Test' } },
    { row: 4, phone: '123', consent: { status: 'unknown' } }
  ]
  const review = reviewSmsCandidates(rows, [{ phone: '+13065550101', suppressed: true }], 'CA')
  assert.equal(review[0].candidate.consent.status, 'withdrawn')
  assert.equal(review[1].duplicate, true)
  assert.equal(review[2].suppressed, true)
  assert.equal(review[3].phone, null)
})

test('headerless CSV is detected and phone/name columns are suggested', () => {
  const { rows } = parseSmsCsv('Prasenjit,3064916040\nBrandon,3062903038\nChris,3066120770\n')
  assert.deepEqual(detectSmsCsvLayout(rows), { hasHeader: false, phoneColumn: 1, nameColumn: 0 })
})

test('CSV with a header row keeps header detection', () => {
  const { rows } = parseSmsCsv('name,phone\nPat,3065550100\n')
  assert.deepEqual(detectSmsCsvLayout(rows), { hasHeader: true, phoneColumn: 1, nameColumn: 0 })
})
