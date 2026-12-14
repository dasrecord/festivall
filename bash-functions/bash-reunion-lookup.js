// Bash can't read Reunion's Firestore directly, so it asks Festivall's reunionCodeLookup function.
export function createReunionCodeLookup({ getUrl, getSecret, fetchImpl = fetch }) {
  return async (idCode) => {
    const response = await fetchImpl(getUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lookup-secret': getSecret() },
      body: JSON.stringify({ code: idCode })
    })
    if (!response.ok) throw new Error(`Reunion code lookup failed with status ${response.status}`)
    const body = await response.json()
    return body.exists === true
  }
}
