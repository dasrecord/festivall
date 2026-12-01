import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createArtistTsv, createMarqueeText } from './livestreamExport.js'

const artists = [
  {
    artistName: 'DJ Café',
    instagram: '@cafe',
    idCode: 'private-code',
    shoutouts: ['Big love to the crew!', 'Follow @friends'],
    logoUrl: 'https://example.com/logo.png',
    headshotUrl: '',
    additionalAssets: ['https://example.com/press']
  },
  {
    artistName: 'Second\tDJ\nName',
    instagram: '@second',
    shoutouts: [],
    logoUrl: '',
    headshotUrl: 'https://example.com/headshot.jpg',
    additionalAssets: []
  }
]

test('marquee is copy-ready Unicode text on one line, with handles and shout-outs', () => {
  assert.equal(
    createMarqueeText(artists),
    'DJ Café @cafe  |  Big love to the crew!  |  Follow @friends  |  Second DJ Name @second'
  )
  assert.equal(createMarqueeText([]), '')
})

test('TSV has exactly six columns and one row per artist, excluding private fields', () => {
  const output = createArtistTsv(artists)
  const rows = output.slice(0, -1).split('\n')
  assert.equal(rows.length, 3)
  rows.forEach((row) => assert.equal(row.split('\t').length, 6))
  assert.equal(rows[1].split('\t')[2], 'Big love to the crew! | Follow @friends')
  assert.ok(output.endsWith('\n'))
  assert.ok(!output.includes('private-code'))
  assert.ok(!createMarqueeText(artists).includes('private-code'))
  assert.ok(output.includes('https://example.com/logo.png'))
})

test('two-artist marquee labels contain both handles and shared shout-outs once', () => {
  const secondArtist = {
    ...artists[1],
    artistName: 'DJ Partner',
    instagram: '@partner',
    idCode: 'second-private-code'
  }
  for (const [setFormat, label] of [
    ['b2b', 'b2b'],
    ['tag-team', 'tag team'],
    ['together', 'together']
  ]) {
    const pair = { ...artists[0], secondArtist, setFormat }
    assert.equal(
      createMarqueeText([pair]),
      `DJ Café @cafe ${label} DJ Partner @partner  |  Big love to the crew!  |  Follow @friends`
    )
  }
})

test('mixed-set TSV appends paired fields, preserves original columns, and excludes both codes', () => {
  const pair = {
    ...artists[0],
    setFormat: 'b2b',
    secondArtist: {
      ...artists[1],
      artistName: 'Partner\tName',
      instagram: '@partner',
      idCode: 'second-private-code',
      logoUrl: 'https://example.com/partner-logo.png',
      additionalAssets: ['https://example.com/partner-press']
    }
  }
  const output = createArtistTsv([artists[1], pair])
  const rows = output
    .slice(0, -1)
    .split('\n')
    .map((row) => row.split('\t'))
  assert.equal(rows.length, 3)
  rows.forEach((row) => assert.equal(row.length, 12))
  assert.deepEqual(rows[0].slice(6), [
    'set_format',
    'second_artist_name',
    'second_instagram',
    'second_logo_url',
    'second_headshot_url',
    'second_additional_asset_urls'
  ])
  assert.deepEqual(rows[1].slice(6), ['solo', '', '', '', '', ''])
  assert.deepEqual(rows[2].slice(6), [
    'b2b',
    'Partner Name',
    '@partner',
    'https://example.com/partner-logo.png',
    'https://example.com/headshot.jpg',
    'https://example.com/partner-press'
  ])
  assert.equal(rows[2][2], 'Big love to the crew! | Follow @friends')
  assert.ok(!output.includes('private-code'))
  assert.ok(!createMarqueeText([pair]).includes('private-code'))
  assert.equal(createArtistTsv([artists[0]]).split('\n')[0].split('\t').length, 6)
})
