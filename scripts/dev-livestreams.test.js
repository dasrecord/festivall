import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rmdir, stat, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { createLivestreamDevMiddleware } from './dev-livestreams.js'

test('local intake HTTP workflow persists across restarts without a Firebase emulator', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'festivall-livestreams-'))
  const filePath = join(directory, 'intakes.local')
  t.after(async () => {
    try {
      await unlink(filePath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    await rmdir(directory)
  })
  const logs = []
  const middleware = () =>
    createLivestreamDevMiddleware({
      filePath,
      verifyToken: async (token) => {
        if (token === 'invalid')
          throw Object.assign(new Error('Invalid token'), { code: 'auth/invalid-id-token' })
        return { uid: token }
      },
      isAdmin: (uid) => uid === 'admin',
      logError: (error) => logs.push(error)
    })
  let instance = middleware()
  const server = createServer((req, res) =>
    instance(req, res, () => {
      res.statusCode = 404
      res.end('Not found')
    })
  )
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(
    () =>
      new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  )
  const base = `http://127.0.0.1:${server.address().port}`
  const request = (path, method = 'GET', token, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    })
  const api = '/api/livestream-admin'
  assert.equal((await request(api)).status, 401)
  assert.equal((await request(api, 'GET', 'invalid')).status, 401)
  assert.equal((await request(api, 'GET', 'visitor')).status, 403)
  assert.equal((await request(api, 'POST', 'admin', { title: '', date: '' })).status, 400)
  const created = await request(api, 'POST', 'admin', { title: 'Test stream', date: '2026-11-27' })
  assert.equal(created.status, 201)
  const { stream } = await created.json()
  const publicPath = `/api/livestream-intake/${stream.id}`
  const publicInfo = await (await request(publicPath)).json()
  assert.equal(publicInfo.stream.title, 'Test stream')
  assert.equal(publicInfo.stream.createdBy, undefined)
  const artist = {
    artistName: 'DJ Café',
    instagram: '@cafe',
    shoutouts: 'Hi crew!\nLove you!',
    idCode: 'AB123',
    submissionId: randomUUID()
  }
  assert.equal((await request(publicPath, 'POST', undefined, artist)).status, 201)
  assert.equal((await request(publicPath, 'POST', undefined, artist)).status, 201)
  assert.equal(
    (await request(publicPath, 'POST', undefined, { ...artist, artistName: 'Changed' })).status,
    409
  )
  const concurrent = await Promise.all(
    [1, 2].map((index) =>
      request(publicPath, 'POST', undefined, {
        ...artist,
        artistName: `DJ ${index}`,
        submissionId: randomUUID()
      })
    )
  )
  assert.deepEqual(
    concurrent.map((response) => response.status),
    [201, 201]
  )
  const pair = {
    ...artist,
    submissionId: randomUUID(),
    setFormat: 'b2b',
    secondArtist: {
      artistName: 'Second DJ',
      instagram: 'second.dj',
      idCode: 'CD456',
      logoUrl: 'https://example.com/logo.png',
      headshotUrl: '',
      additionalAssets: ''
    }
  }
  assert.equal((await request(publicPath, 'POST', undefined, pair)).status, 201)
  assert.equal((await request(publicPath, 'POST', undefined, pair)).status, 201)
  assert.equal(
    (
      await request(publicPath, 'POST', undefined, {
        ...pair,
        secondArtist: { ...pair.secondArtist, artistName: 'Changed partner' }
      })
    ).status,
    409
  )
  instance = middleware()
  const details = await (await request(`${api}/${stream.id}`, 'GET', 'admin')).json()
  assert.equal(details.artists.length, 4)
  assert.equal(details.artists[0].artistName, 'DJ Café')
  assert.equal(details.artists[0].idCode, 'ab123')
  assert.deepEqual(details.artists[0].shoutouts, ['Hi crew!', 'Love you!'])
  assert.equal(details.artists[3].setFormat, 'b2b')
  assert.equal(details.artists[3].secondArtist.instagram, '@second.dj')
  assert.equal(details.artists[3].secondArtist.idCode, 'cd456')
  assert.equal(
    (await request(`${api}/${stream.id}`, 'PATCH', 'admin', { open: false })).status,
    200
  )
  assert.equal((await request(publicPath, 'POST', undefined, artist)).status, 410)
  assert.equal((await request(`${api}/${stream.id}`, 'PATCH', 'admin', { open: true })).status, 200)
  assert.equal(JSON.parse(await readFile(filePath, 'utf8')).streams.length, 1)
  assert.equal((await stat(filePath)).mode & 0o777, 0o600)
  assert.equal((await request('/unrelated')).status, 404)
  assert.equal((await fetch(`${base}${api}`, { method: 'POST', body: '{invalid' })).status, 400)
  assert.equal(logs.length, 0)
})
