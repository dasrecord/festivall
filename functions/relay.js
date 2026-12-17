// Posts to the Vercel relay that forwards to Slack and email. When notifications are
// disabled (the default outside production), the request is logged and skipped.
export function createPostRelay({ baseUrl, isEnabled, fetchImpl = fetch, log = console.log }) {
  return async function postRelay(path, body) {
    if (!isEnabled()) {
      log(`Notifications disabled; skipped relay ${path}`)
      return false
    }
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (!response.ok)
      throw new Error(`Relay ${path} responded ${response.status}: ${response.statusText}`)
    return true
  }
}
