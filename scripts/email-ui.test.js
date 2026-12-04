import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import puppeteer from 'puppeteer'
import { SMS_ADMIN_UID } from '../functions/admin-uids.js'
import { createEmailHandler } from '../functions/email-handler.js'
import { emailKey, planEmailPreview } from '../functions/email-policy.js'

test(
  'mobile email desk reviews a CSV and previews purpose-specific consent without sending',
  { timeout: 90000 },
  async () => {
    const contacts = new Map()
    const requests = []
    const handler = createEmailHandler({
      dataReady: () => true,
      verifyToken: async () => ({ uid: SMS_ADMIN_UID, auth_time: Date.now() / 1000 }),
      logError: (error) => {
        throw error
      },
      store: {
        list: async () => ({ contacts: [...contacts.values()], nextCursor: null }),
        importContact: async (row) => {
          const id = emailKey(row.email)
          const previous = contacts.get(id)
          contacts.set(id, {
            id,
            email: row.email,
            name: row.name,
            sources: [row.source],
            consents: { ...previous?.consents, [row.purpose]: row.consent },
            suppressed: false
          })
          return { id }
        },
        preview: async (input) => planEmailPreview(input, [...contacts.values()], new Set())
      }
    })
    const fixture = {
      name: 'email-fixture',
      enforce: 'pre',
      resolveId(id) {
        if (id === '/email-entry.js') return '\0email-entry'
      },
      load(id) {
        if (id === '\0email-entry')
          return `
        import {createApp,h} from 'vue';
        import Desk from '/src/views/AdminEmailDeskView.vue';
        createApp(Desk).component('RouterLink',{props:['to'],setup:(p,{slots})=>()=>h('a',{href:p.to},slots.default())}).mount('#app');
      `
        if (id === resolve('src/firebase.js'))
          return `
        export const festivall_auth = {
          currentUser: { uid: ${JSON.stringify(SMS_ADMIN_UID)}, email: 'test@example.invalid',
            getIdToken: async () => 'synthetic', providerData: [] },
          onAuthStateChanged: (callback) => { callback(festivall_auth.currentUser); return () => {} }
        };
      `
      },
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url === '/fixture') {
            res.setHeader('Content-Type', 'text/html')
            return res.end(
              '<!doctype html><meta name="viewport" content="width=device-width"><div id="app"></div><script type="module" src="/email-entry.js"></script>'
            )
          }
          if (!req.url?.startsWith('/api/email-desk')) return next()
          requests.push(`${req.method} ${req.url}`)
          let body = ''
          for await (const chunk of req) body += chunk
          req.body = body ? JSON.parse(body) : undefined
          const url = new URL(req.url, 'http://localhost')
          req.path = url.pathname
          req.query = Object.fromEntries(url.searchParams)
          req.get = (name) => req.headers[name.toLowerCase()]
          res.set = (name, value) => {
            res.setHeader(name, value)
            return res
          }
          res.status = (code) => {
            res.statusCode = code
            return res
          }
          res.json = (value) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(value))
            return res
          }
          await handler(req, res)
        })
      }
    }
    const server = await createServer({
      configFile: false,
      plugins: [vue(), fixture],
      resolve: { alias: { '@': resolve('src') } },
      server: { host: '127.0.0.1', port: 0 },
      logLevel: 'error'
    })
    let browser
    try {
      await server.listen()
      browser = await puppeteer.launch({ headless: true })
      const page = await browser.newPage()
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
      const pageErrors = []
      page.on('pageerror', (error) => pageErrors.push(error.message))
      await page.setRequestInterception(true)
      page.on('request', (request) =>
        new URL(request.url()).hostname === '127.0.0.1' ? request.continue() : request.abort()
      )
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/fixture`)
      await page.waitForSelector('input[type=file]')
      await page.evaluate(() => {
        const transfer = new DataTransfer()
        transfer.items.add(
          new File(['Name,Email\nSynthetic Artist,artist@example.test'], 'synthetic.csv', {
            type: 'text/csv'
          })
        )
        const input = document.querySelector('input[type=file]')
        input.files = transfer.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await page.waitForFunction(() => document.body.textContent.includes('File parsed'))
      const field = async (label, value, occurrence = 0) =>
        page.evaluate(
          (text, next, index) => {
            const element = [...document.querySelectorAll('label')]
              .filter((l) => l.textContent.trim().startsWith(text))
              [index]?.querySelector('input,select,textarea')
            if (!element) throw new Error(`Missing ${text}`)
            if (element.type === 'checkbox') {
              if (element.checked !== next) element.click()
            } else {
              element.value = next
              element.dispatchEvent(new Event('input', { bubbles: true }))
              element.dispatchEvent(new Event('change', { bubbles: true }))
            }
          },
          label,
          value,
          occurrence
        )
      const click = async (text) =>
        page.evaluate((label) => {
          const button = [...document.querySelectorAll('button')].find(
            (item) => item.textContent.trim() === label
          )
          if (!button || button.disabled) throw new Error(`Unavailable: ${label}`)
          button.click()
        }, text)
      await field('Email column', '1')
      await field('Name column', '0')
      await field('Consent ', 'express')
      await field('Consent evidence', 'Synthetic outreach permission')
      await field('I reviewed', true)
      await click('Import reviewed contacts')
      await page.waitForFunction(() => document.body.textContent.includes('Import complete'))
      await field('Synthetic Artist', true)
      await field('Subject', 'Hello')
      await field('Plain-text message', 'Synthetic message')
      await click('Preview eligibility')
      await page.waitForFunction(() => document.body.textContent.includes('1 eligible; 0 excluded'))
      await field('Purpose', 'promotion', 1)
      await click('Preview eligibility')
      await page.waitForFunction(() => document.body.textContent.includes('0 eligible; 1 excluded'))
      assert.equal(
        requests.some((item) => item.includes('/send')),
        false
      )
      assert.deepEqual(pageErrors, [])
    } finally {
      if (browser) await browser.close()
      await server.close()
    }
  }
)
