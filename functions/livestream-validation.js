function text(value, label, max, required = false) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    [...value].some((character) => {
      const code = character.charCodeAt(0)
      return (code < 32 && ![9, 10, 13].includes(code)) || code === 127
    })
  ) {
    throw new Error(`${label} must be text of at most ${max} characters.`)
  }
  const result = value.trim()
  if (required && !result) throw new Error(`${label} is required.`)
  return result
}

function url(value, label) {
  const result = text(value, label, 2048)
  if (!result) return ''
  let parsed
  try {
    parsed = new URL(result)
  } catch {
    throw new Error(`${label} must be an HTTP or HTTPS link.`)
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error(`${label} must be an HTTP or HTTPS link without credentials.`)
  }
  return result
}

export function validateStream(body) {
  const title = text(body.title, 'Livestream title', 120, true)
  const date = text(body.date, 'Livestream date', 10, true)
  const parsed = new Date(`${date}T00:00:00Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error('Enter a valid livestream date.')
  }
  return { title, date }
}

function validateProfile(body, prefix = '') {
  const artistName = text(body.artistName, `${prefix}Artist name`, 120, true)
  const idCode = text(body.idCode ?? '', `${prefix}Festivall ID code`, 64).toLowerCase()
  if (idCode && !/^[a-z0-9-]+$/.test(idCode))
    throw new Error('ID codes may contain letters, numbers, and hyphens.')
  const instagram = text(body.instagram, `${prefix}Instagram handle`, 31, true).replace(/^@/, '')
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(instagram))
    throw new Error('Enter an Instagram @handle, not a profile URL.')
  const additionalAssets = text(
    body.additionalAssets ?? '',
    `${prefix}Additional asset links`,
    10000
  )
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (additionalAssets.length > 10) throw new Error('Use up to 10 additional asset links.')
  return {
    artistName,
    idCode,
    instagram: `@${instagram}`,
    logoUrl: url(body.logoUrl ?? '', `${prefix}Logo link`),
    headshotUrl: url(body.headshotUrl ?? '', `${prefix}Headshot link`),
    additionalAssets: additionalAssets.map((link) => url(link, `${prefix}Additional asset link`))
  }
}

export function validateArtist(body) {
  const profile = validateProfile(body)
  const shoutouts = text(body.shoutouts ?? '', 'Shout-outs', 3000)
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (shoutouts.length > 20 || shoutouts.some((line) => line.length > 300)) {
    throw new Error('Use up to 20 shout-outs, each at most 300 characters.')
  }
  if (body.setFormat === undefined && body.secondArtist === undefined) {
    return { ...profile, shoutouts }
  }
  if (!['b2b', 'tag-team', 'together'].includes(body.setFormat)) {
    throw new Error('Choose B2B, tag team, or performing together for a two-artist set.')
  }
  if (
    !body.secondArtist ||
    typeof body.secondArtist !== 'object' ||
    Array.isArray(body.secondArtist)
  ) {
    throw new Error('Second artist information is required for a two-artist set.')
  }
  return {
    ...profile,
    shoutouts,
    setFormat: body.setFormat,
    secondArtist: validateProfile(body.secondArtist, 'Second artist: ')
  }
}
