import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'

import { fileURLToPath, URL } from 'node:url'
import dotenv from 'dotenv'
import { resolve } from 'path'
import { shortLinkDevPlugin } from './scripts/dev-short-links.js'
import { livestreamDevPlugin } from './scripts/dev-livestreams.js'
import process from 'node:process'

dotenv.config({path: resolve(__dirname, '.env.festivall')})
const smsOrigin = process.env.SMS_DESK_API_ORIGIN
const smsFunctionOrigin = 'https://us-central1-festivall-6969.cloudfunctions.net'
const smsOrigins = new Set([
  'https://festivall.ca',
  'https://www.festivall.ca',
  'https://festivall-6969.web.app',
  'https://festivall-6969.firebaseapp.com',
  smsFunctionOrigin
])
if (smsOrigin && !smsOrigins.has(smsOrigin))
  throw new Error('SMS_DESK_API_ORIGIN must be a trusted Festivall Hosting or Functions HTTPS origin, without a path or credentials.')
const smsUnavailablePlugin: Plugin = {
  name: 'reunion-sms-api-unavailable',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/api/reunion-sms') && !req.url?.startsWith('/api/email-desk')) return next()
      res.statusCode = 503
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'Set SMS_DESK_API_ORIGIN to your deployed Festivall Hosting HTTPS origin and restart Vite. Shared desk records require the deployed backend; local CSV parsing does not.' }))
    })
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueJsx(),
    shortLinkDevPlugin(),
    livestreamDevPlugin(),
    ...(smsOrigin ? [] : [smsUnavailablePlugin]),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    proxy: smsOrigin ? {
      '/api/reunion-sms': {
        target: smsOrigin,
        changeOrigin: true,
        ...(smsOrigin === smsFunctionOrigin
          ? { rewrite: (path: string) => `/reunionSmsDesk${path}` }
          : {})
      },
      '/api/email-desk': {
        target: smsOrigin === smsFunctionOrigin ? 'https://festivall.ca' : smsOrigin,
        changeOrigin: true
      }
    } : undefined,
    port: 5173,
    host: 'localhost'
  }
});