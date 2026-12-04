import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createIftttEmailSender, formatIftttEmailBody, IftttEmailError } from './ifttt-email.js'

const webhook = 'https://maker.ifttt.com/trigger/email/with/key/synthetic_test_key'

test('maps one message to IFTTT values and reports acceptance, not delivery', async () => {
  let call
  const send = createIftttEmailSender({
    webhookUrl: webhook,
    fetcher: async (...args) => {
      call = args
      return { ok: true, status: 200 }
    }
  })
  const result = await send({ to: 'recipient@example.test', subject: 'Subject', body: 'Body' })
  assert.equal(call[0], webhook)
  assert.equal(call[1].method, 'POST')
  assert.equal(call[1].redirect, 'error')
  assert.deepEqual(JSON.parse(call[1].body), {
    value1: 'recipient@example.test',
    value2: 'Subject',
    value3: '<p>Body</p>'
  })
  assert.deepEqual(result, { status: 'accepted-by-ifttt', delivered: false })
})

test('formats plain text as paragraphs and line breaks while escaping HTML', () => {
  assert.equal(
    formatIftttEmailBody('  Hello <Alex> & "friends"\r\nSecond line\r\n \r\nIt\'s ready!  '),
    '<p>Hello &lt;Alex&gt; &amp; &quot;friends&quot;<br>Second line</p>\n<p>It&#39;s ready!</p>'
  )
  assert.equal(formatIftttEmailBody('Emoji 🎵\nhttps://festivall.ca'), '<p>Emoji 🎵<br>https://festivall.ca</p>')
  assert.throws(() => formatIftttEmailBody(' \n '), { outcome: 'not-attempted' })
})

test('rejects invalid endpoints and incomplete messages before making a request', async () => {
  for (const webhookUrl of [
    'https://example.com/trigger/email/with/key/secret',
    'http://maker.ifttt.com/trigger/email/with/key/secret',
    'https://maker.ifttt.com/trigger/other/with/key/secret',
    `${webhook}?extra=secret`,
    'not a URL'
  ]) {
    assert.throws(
      () => createIftttEmailSender({ webhookUrl }),
      (error) => error instanceof IftttEmailError && error.outcome === 'not-attempted'
    )
  }
  const send = createIftttEmailSender({
    webhookUrl: webhook,
    fetcher: () => assert.fail('Unexpected webhook request')
  })
  await assert.rejects(send({ to: '', subject: 'Subject', body: 'Body' }), {
    outcome: 'not-attempted'
  })
})

test('does not retry or expose webhook secrets when the outcome is uncertain', async () => {
  for (const fetcher of [
    async () => {
      throw new Error(`Network error at ${webhook}`)
    },
    async () => ({ ok: false, status: 503 })
  ]) {
    let calls = 0
    const send = createIftttEmailSender({
      webhookUrl: webhook,
      fetcher: async (...args) => {
        calls++
        return fetcher(...args)
      }
    })
    await assert.rejects(send({ to: 'test@example.test', subject: 'S', body: 'B' }), (error) => {
      assert.equal(error.outcome, 'unknown')
      assert.doesNotMatch(error.message, /synthetic_test_key/)
      return true
    })
    assert.equal(calls, 1)
  }
})
