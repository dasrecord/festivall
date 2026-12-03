/* global globalThis */
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { startAnimatedFavicon } from './animatedFavicon.js'

test('cycles eight existing PNG frames and honors reduced motion', () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const icon = {
    href: '/festivall_logo.png',
    setAttribute(name, value) {
      assert.equal(name, 'href')
      this.href = value
    },
  }
  const preference = {
    matches: false,
    addEventListener(type, callback) {
      assert.equal(type, 'change')
      this.callback = callback
    },
    removeEventListener(type, callback) {
      assert.equal(type, 'change')
      assert.equal(callback, this.callback)
      this.callback = undefined
    },
  }
  let tick
  let nextId = 0
  const activeIntervals = new Map()
  globalThis.document = { querySelector: () => icon }
  globalThis.window = {
    matchMedia: (query) => {
      assert.equal(query, '(prefers-reduced-motion: reduce)')
      return preference
    },
    setInterval(callback, duration) {
      assert.equal(duration, 240)
      tick = callback
      activeIntervals.set(++nextId, callback)
      return nextId
    },
    clearInterval(id) {
      activeIntervals.delete(id)
    },
  }

  try {
    const cleanup = startAnimatedFavicon()
    assert.equal(activeIntervals.size, 1)
    for (let frame = 0; frame < 8; frame++) {
      assert.equal(icon.href, `/favicon-frames/${frame}.png`)
      const png = readFileSync(new URL(`../../public/favicon-frames/${frame}.png`, import.meta.url))
      assert.deepEqual(png.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      tick()
    }
    assert.equal(icon.href, '/favicon-frames/0.png')

    preference.matches = true
    preference.callback()
    assert.equal(activeIntervals.size, 0)
    assert.equal(icon.href, '/festivall_logo.png')

    preference.matches = false
    preference.callback()
    assert.equal(activeIntervals.size, 1)
    assert.equal(icon.href, '/favicon-frames/0.png')
    cleanup()
    assert.equal(activeIntervals.size, 0)
    assert.equal(icon.href, '/festivall_logo.png')
    assert.equal(preference.callback, undefined)
  } finally {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})
