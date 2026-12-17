export const formatStamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
export const escapeText = (value) => String(value).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')
  .replace(/,/g, '\\,').replace(/;/g, '\\;')

export function foldLine(line) {
  const encoder = new TextEncoder()
  const parts = []
  let part = ''
  let bytes = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (bytes + size > 75) {
      parts.push(part)
      part = ' '
      bytes = 1
    }
    part += character
    bytes += size
  }
  parts.push(part)
  return parts.join('\r\n')
}

export const serializeCalendar = (lines) => lines.map(foldLine).join('\r\n') + '\r\n'
