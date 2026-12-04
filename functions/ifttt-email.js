export class IftttEmailError extends Error {
  constructor(message, outcome) {
    super(message)
    this.name = 'IftttEmailError'
    this.outcome = outcome
  }
}

export function formatIftttEmailBody(body) {
  if (typeof body !== 'string' || !body.trim())
    throw new IftttEmailError('Email body is required.', 'not-attempted')
  const escaped = body
    .trim()
    .replace(/\r\n?/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
  return escaped
    .split(/\n[ \t]*\n+/)
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br>')}</p>`)
    .join('\n')
}

export function createIftttEmailSender({ webhookUrl, fetcher = fetch }) {
  let url
  try {
    url = new URL(webhookUrl)
  } catch {
    throw new IftttEmailError('Invalid IFTTT email webhook configuration.', 'not-attempted')
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'maker.ifttt.com' ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/trigger\/email\/with\/key\/[A-Za-z0-9_-]+$/.test(url.pathname)
  )
    throw new IftttEmailError('Invalid IFTTT email webhook configuration.', 'not-attempted')

  return async ({ to, subject, body }) => {
    if (
      typeof to !== 'string' ||
      !to.trim() ||
      typeof subject !== 'string' ||
      !subject.trim() ||
      typeof body !== 'string' ||
      !body.trim()
    )
      throw new IftttEmailError('Recipient, subject, and body are required.', 'not-attempted')

    let response
    try {
      response = await fetcher(url.href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value1: to, value2: subject, value3: formatIftttEmailBody(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      })
    } catch {
      throw new IftttEmailError(
        'IFTTT request outcome is unknown. Check manually before retrying.',
        'unknown'
      )
    }
    if (!response.ok)
      throw new IftttEmailError(
        `IFTTT returned HTTP ${response.status}; delivery is unknown. Check manually before retrying.`,
        'unknown'
      )
    return { status: 'accepted-by-ifttt', delivered: false }
  }
}
