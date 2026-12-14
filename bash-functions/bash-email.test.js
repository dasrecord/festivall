import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createBashEmailer, calendarUrl } from './bash-email.js'

function recorder() {
  const calls = []
  return { calls, postRelay: async (path, body) => calls.push({ path, body }) }
}

test('offer posts to the thebash_email route with value1/2/3', async () => {
  const { calls, postRelay } = recorder()
  await createBashEmailer({ postRelay }).offer({
    name: 'Ehachiles',
    email: 'dj@example.com',
    roleLabel: 'DJ',
    offerUrl: 'https://festivall.ca/bash/artist/abcde',
  })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/thebash_email')
  assert.equal(calls[0].body.value1, 'dj@example.com')
  assert.equal(calls[0].body.value2, 'Festivall wants to book you')
  assert.match(calls[0].body.value3, /https:\/\/festivall\.ca\/bash\/artist\/abcde/)
})

test('email body is a multi-line HTML document', async () => {
  const { calls, postRelay } = recorder()
  await createBashEmailer({ postRelay }).offer({
    name: 'DJ',
    email: 'dj@example.com',
    roleLabel: 'DJ',
    offerUrl: 'https://festivall.ca/bash/artist/abcde',
  })
  const body = calls[0].body.value3
  assert.match(body, /^<!DOCTYPE html>/)
  assert.ok(body.split('\n').length > 5)
  assert.match(body, /<\/p>\n/)
})

test('escapes names so user input cannot inject HTML', async () => {
  const { calls, postRelay } = recorder()
  await createBashEmailer({ postRelay }).ticket({
    name: '<img src=x onerror=alert(1)>',
    email: 'buyer@example.com',
    tierLabel: 'Early bird',
    ticketUrl: 'https://festivall.ca/bash/ticket/o1',
  })
  assert.equal(calls[0].body.value3.includes('<img'), false)
  assert.match(calls[0].body.value3, /&lt;img/)
})

test('ticket email links to the ticket page and a Google Calendar event', async () => {
  const { calls, postRelay } = recorder()
  await createBashEmailer({ postRelay }).ticket({
    name: 'Pat',
    email: 'buyer@example.com',
    tierLabel: 'Early bird',
    ticketUrl: 'https://festivall.ca/bash/ticket/o1',
  })
  assert.equal(calls[0].body.value2, 'Your ticket: The Bash 2027')
  assert.match(calls[0].body.value3, /bash\/ticket\/o1/)
  assert.match(calls[0].body.value3, /calendar\.google\.com/)
})

test('calendar link uses the event start and end in UTC', () => {
  const url = new URL(calendarUrl())
  assert.equal(url.searchParams.get('dates'), '20270310T020000Z/20270310T080000Z')
})
