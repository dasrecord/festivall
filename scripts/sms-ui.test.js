import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import puppeteer from 'puppeteer'
import { SMS_ADMIN_UID, planCampaign } from '../functions/sms-policy.js'
import { createSmsHandler } from '../functions/sms-handler.js'
import { phoneKey } from '../functions/sms-store.js'

test(
  'phone and laptop UI import a 428-person arbitrary CSV, exclude STOP, review and save a zero-send campaign',
  { timeout: 90000 },
  async () => {
    const contacts = new Map()
    const campaigns = new Map()
    const inboxEntries = [{ id: 'a'.repeat(64), phone: null, sender: '35533',
      message: 'Synthetic shortcode notification', receivedAt: new Date().toISOString(),
      keyword: '', status: 'non-addressable-needs-review', replyDraft: '' }]
    const requests = []
    let paused = false
    const plan = (input) => ({
      ...planCampaign(input, [...contacts.values()]),
      fingerprint: 'f'.repeat(64)
    })
    const handler = createSmsHandler({
      dataReady: () => true,
      verifyToken: async (token) => {
        assert.equal(token, 'synthetic-ui-token')
        return { uid: SMS_ADMIN_UID, auth_time: Date.now() / 1000 }
      },
      logError: (error) => {
        throw error
      },
      store: {
        summary: async () => ({ campaigns: [...campaigns.values()], inbox: inboxEntries, worker: null }),
        control: async () => ({ paused }),
        listContacts: async () => ({ contacts: [...contacts.values()], nextCursor: null }),
        importChunk: async (_, __, rows) =>
          rows.map((row) => {
            const id = phoneKey(row.phone)
            contacts.set(id, {
              ...row,
              id,
              sources: [row.source],
              suppressed: row.consent.status === 'withdrawn'
            })
            return {
              row: row.row,
              id,
              action: 'created',
              suppressed: row.consent.status === 'withdrawn',
              nameConflict: false
            }
          }),
        plan: async (input) => plan(input),
        createDryRun: async (input, id) => {
          const campaign = {
            ...plan(input),
            id,
            status: 'dry-run-complete',
            mode: 'dry-run',
            createdAt: new Date().toISOString(),
            sentCount: 0
          }
          campaigns.set(id, campaign)
          return campaign
        },
        campaignDetails: async (id) => ({
          campaign: campaigns.get(id),
          recipients: campaigns.get(id).recipients.map((r) => ({ ...r, status: 'preview-only' }))
        }),
        emergencyPause: async () => {
          paused = true
        },
        reviewInbox: async (id, draft) => {
          const entry = inboxEntries.find((item) => item.id === id)
          assert.ok(entry)
          entry.replyDraft = draft
          entry.status = 'reviewed-not-sent'
        },
        campaignAction: async (id, action) => {
          campaigns.get(id).status =
            action === 'pause' ? 'paused' : action === 'resume' ? 'dry-run-complete' : 'cancelled'
        }
      }
    })
    const fixture = {
      name: 'sms-ui-test-fixture',
      enforce: 'pre',
      resolveId(id) {
        if (id === '/sms-ui-entry.js') return '\0sms-ui-entry'
      },
      load(id) {
        if (id === '\0sms-ui-entry')
          return `
        import {createApp,h} from 'vue';
        import Sms from '/src/views/AdminReunionSmsView.vue';
        createApp(Sms).component('RouterLink',{props:['to'],setup:(props,{slots})=>()=>h('a',{href:props.to},slots.default())}).mount('#app');
      `
        if (id === resolve('src/firebase.js'))
          return `
        export const festivall_auth = {
          currentUser: { uid: ${JSON.stringify(SMS_ADMIN_UID)}, email: 'synthetic@example.invalid',
            getIdToken: async () => 'synthetic-ui-token', providerData: [] },
          onAuthStateChanged: (callback) => { callback(festivall_auth.currentUser); return () => {} }
        };
      `
      },
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url === '/sms-ui-fixture') {
            res.setHeader('Content-Type', 'text/html')
            return res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
            <style>*{box-sizing:border-box}body{margin:0}:root{--festivall-baby-blue:#a2d7ff}</style>
            <div id="app"></div><script type="module" src="/sms-ui-entry.js"></script>`)
          }
          if (!req.url?.startsWith('/api/reunion-sms')) return next()
          requests.push(req.url)
          let raw = ''
          for await (const chunk of req) raw += chunk
          req.body = raw ? JSON.parse(raw) : undefined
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
          res.json = (body) => {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(body))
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
      const address = server.httpServer.address()
      assert.equal(typeof address, 'object')
      browser = await puppeteer.launch({ headless: true })
      const page = await browser.newPage()
      page.setDefaultTimeout(10000)
      const pageErrors = []
      page.on('pageerror', (error) => pageErrors.push(error.message))
      await page.setRequestInterception(true)
      page.on('request', (request) => {
        if (new URL(request.url()).hostname !== '127.0.0.1') request.abort()
        else request.continue()
      })
      await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true })
      await page.goto(`http://127.0.0.1:${address.port}/sms-ui-fixture`)
      await page.waitForSelector('.sms-tabs')
      const click = async (text) => {
        await page.waitForFunction(
          (label) =>
            [...document.querySelectorAll('button')].some(
              (button) => button.textContent.trim() === label && !button.disabled
            ),
          {},
          text
        )
        await page.evaluate((label) => {
          const button = [...document.querySelectorAll('button')].find(
            (b) => b.textContent.trim() === label
          )
          if (!button || button.disabled) throw new Error(`Button unavailable: ${label}`)
          button.click()
        }, text)
      }
      const field = async (text, value) => {
        await page.evaluate(
          (label, next) => {
            const target = [...document.querySelectorAll('label')]
              .find((l) => l.textContent.trim().startsWith(label))
              ?.querySelector('input,select,textarea')
            if (!target) throw new Error(`Field unavailable: ${label}`)
            if (target.type === 'checkbox') {
              if (target.checked !== next) target.click()
            } else {
              target.value = next
              target.dispatchEvent(new Event('input', { bubbles: true }))
              target.dispatchEvent(new Event('change', { bubbles: true }))
            }
          },
          text,
          value
        )
      }
      const fits = async (width) => {
        await page.setViewport({ width, height: 844, isMobile: width < 500, hasTouch: width < 500 })
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
          `Horizontal overflow at ${width}px`
        )
        assert.equal(
          await page.evaluate(() =>
            [...document.querySelectorAll('button')]
              .filter((b) => b.getBoundingClientRect().height > 0)
              .every((b) => b.getBoundingClientRect().height >= 44)
          ),
          true
        )
      }
      await page.waitForFunction(
        () => document.querySelector('[aria-busy]')?.getAttribute('aria-busy') === 'false'
      )
      await click('import')
      const csv = [
        'consent,telephone,contact',
        ...Array.from(
          { length: 428 },
          (_, i) => `yes,+1306555${String(100 + i).padStart(4, '0')},Person ${i}`
        ),
        'STOP,+13065550100,Duplicate',
        'yes,123,Invalid'
      ].join('\n')
      await page.evaluate((content) => {
        const transfer = new DataTransfer()
        transfer.items.add(new File([content], 'synthetic-saskatoon.csv', { type: 'text/csv' }))
        const input = document.querySelector('input[type=file]')
        input.files = transfer.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
      }, csv)
      await page.waitForFunction(() => document.body.textContent.includes('File parsed locally.'))
      await field('Name column', '2')
      await field('Phone column', '1')
      await field('Consent / withdrawal column', '0')
      await field('Reviewed consent for this list', 'express')
      await field(
        'Consent evidence / source / scope',
        'Synthetic fixture consent; no real contact data.'
      )
      await field('I reviewed the mapping', true)
      await fits(320)
      await click('Import reviewed contacts')
      await page.waitForFunction(() => document.body.textContent.includes('Import complete: 428'))
      assert.equal(contacts.size, 428)
      assert.equal(contacts.get(phoneKey('+13065550100')).suppressed, true)
      await click('contacts')
      await field('Selection batch size', '30')
      await click('Select next batch')
      await page.waitForFunction(() => document.body.textContent.includes('30 selected'))
      await click('Clear selection')
      await click('Select all matching (428)')
      await click('Compose campaign')
      await field('Title', 'Synthetic mobile campaign')
      await field('Recipients per batch', '25')
      await click('Preview current contacts and exclusions')
      await page.waitForFunction(() => document.body.textContent.includes('427 eligible'))
      await fits(390)
      await field('I reviewed the variants', true)
      await click('Save shared dry run — 0 SMS')
      await page.waitForFunction(() =>
        document.body.textContent.includes('Shared dry-run history saved')
      )
      assert.equal(campaigns.size, 1)
      assert.equal([...campaigns.values()][0].eligibleCount, 427)
      assert.equal([...campaigns.values()][0].sentCount, 0)
      await fits(1280)
      await click('status')
      await click('Open campaign')
      await click('Pause review')
      await page.waitForFunction(() =>
        document.body.textContent.includes('Campaign pause recorded.')
      )
      await click('Resume dry-run review')
      await page.waitForFunction(() =>
        document.body.textContent.includes('Dry-run review resumed.')
      )
      await click('Emergency pause')
      await page.waitForFunction(() => document.body.textContent.includes('Global pause is active'))
      assert.equal(paused, true)
      await fits(390)
      await click('inbox')
      await page.waitForFunction(() => document.body.textContent.includes('35533'))
      await click('Review reply draft')
      await page.waitForFunction(() => document.body.textContent.includes('not an eligible SMS reply destination'))
      await field('I reviewed this draft', true)
      await click('Save reviewed draft')
      await page.waitForFunction(() => document.body.textContent.includes('It was NOT sent.'))
      assert.equal(inboxEntries[0].status, 'reviewed-not-sent')
      assert.deepEqual(pageErrors, [])
      assert.equal(
        requests.some((path) => path.includes('/messages')),
        false
      )
    } finally {
      if (browser) await browser.close()
      await server.close()
    }
  }
)
