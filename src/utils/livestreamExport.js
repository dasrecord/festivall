const cell = (value) =>
  String(value)
    .replace(/[\t\r\n]+/g, ' ')
    .trim()

export function createMarqueeText(artists) {
  return artists
    .flatMap((artist) => [createSetLabel(artist), ...artist.shoutouts.map(cell)])
    .join('  |  ')
}

export function setFormatLabel(format) {
  switch (format) {
    case 'b2b':
      return 'b2b'
    case 'tag-team':
      return 'tag team'
    case 'together':
      return 'together'
    default:
      throw new Error('Invalid two-artist set format.')
  }
}

export function createSetLabel(artist) {
  const first = `${cell(artist.artistName)} ${cell(artist.instagram)}`
  if (!artist.secondArtist) return first
  return `${first} ${setFormatLabel(artist.setFormat)} ${cell(artist.secondArtist.artistName)} ${cell(artist.secondArtist.instagram)}`
}

export function createArtistTsv(artists) {
  const hasPairs = artists.some((artist) => artist.secondArtist)
  const rows = [
    ['artist_name', 'instagram', 'shoutouts', 'logo_url', 'headshot_url', 'additional_asset_urls'],
    ...artists.map((artist) => [
      artist.artistName,
      artist.instagram,
      artist.shoutouts.join(' | '),
      artist.logoUrl,
      artist.headshotUrl,
      artist.additionalAssets.join(' | ')
    ])
  ]
  if (hasPairs) {
    rows[0].push(
      'set_format',
      'second_artist_name',
      'second_instagram',
      'second_logo_url',
      'second_headshot_url',
      'second_additional_asset_urls'
    )
    artists.forEach((artist, index) => {
      const second = artist.secondArtist
      rows[index + 1].push(
        second ? artist.setFormat : 'solo',
        second?.artistName ?? '',
        second?.instagram ?? '',
        second?.logoUrl ?? '',
        second?.headshotUrl ?? '',
        second?.additionalAssets.join(' | ') ?? ''
      )
    })
  }
  return rows.map((row) => row.map(cell).join('\t')).join('\n') + '\n'
}
