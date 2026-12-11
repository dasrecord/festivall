import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import process from 'node:process'
import { createServer, loadConfigFromFile } from 'vite'

test('local SMS proxy routes both direct Functions and existing Hosting origins', async () => {
  const previous = process.env.SMS_DESK_API_ORIGIN
  const received = []
  const upstream = createHttpServer((req, res) => {
    received.push({ url: req.url, authorization: req.headers.authorization })
    res.writeHead(204).end()
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  try {
    for (const [origin, expected] of [
      ['https://us-central1-festivall-6969.cloudfunctions.net', '/reunionSmsDesk/api/reunion-sms/summary?test=1'],
      ['https://festivall.ca', '/api/reunion-sms/summary?test=1']
    ]) {
      process.env.SMS_DESK_API_ORIGIN = origin
      const loaded = await loadConfigFromFile({ command: 'serve', mode: 'development' })
      assert.ok(loaded)
      const proxy = loaded.config.server.proxy['/api/reunion-sms']
      const server = await createServer({
        configFile: false,
        logLevel: 'silent',
        server: {
          host: '127.0.0.1',
          port: 0,
          hmr: false,
          proxy: {
            '/api/reunion-sms': {
              ...proxy,
              target: `http://127.0.0.1:${upstream.address().port}`
            }
          }
        }
      })
      try {
        await server.listen()
        const port = server.httpServer.address().port
        const response = await fetch(`http://127.0.0.1:${port}/api/reunion-sms/summary?test=1`, {
          headers: { authorization: 'Bearer synthetic-token' }
        })
        assert.equal(response.status, 204)
        assert.deepEqual(received.pop(), {
          url: expected,
          authorization: 'Bearer synthetic-token'
        })
      } finally {
        await server.close()
      }
    }
  } finally {
    if (previous === undefined) delete process.env.SMS_DESK_API_ORIGIN
    else process.env.SMS_DESK_API_ORIGIN = previous
    await new Promise((resolve) => upstream.close(resolve))
  }
})
