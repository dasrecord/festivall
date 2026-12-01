import { festivall_auth } from '@/firebase'

export interface StreamIntake {
  id: string
  title: string
  date: string
  open: boolean
}

export interface ArtistProfile {
  artistName: string
  instagram: string
  idCode: string
  logoUrl: string
  headshotUrl: string
  additionalAssets: string[]
}

export interface ArtistSubmission extends ArtistProfile {
  id: string
  shoutouts: string[]
  submittedAt: string
  setFormat?: 'b2b' | 'tag-team' | 'together'
  secondArtist?: ArtistProfile
}

interface IntakeResponse {
  streams?: StreamIntake[]
  stream?: StreamIntake
  artists?: ArtistSubmission[]
  ok?: boolean
}

export async function requestLivestream(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' = 'GET',
  body?: object,
  admin = false
): Promise<IntakeResponse> {
  const headers: Record<string, string> = {}
  if (admin) {
    const user = festivall_auth.currentUser
    if (!user) throw new Error('Please sign in again.')
    headers.Authorization = `Bearer ${await user.getIdToken()}`
  }
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error(
      'Livestream service unavailable. On the live site, deploy the livestreamIntake function and Hosting rewrites. Locally, restart the Vite dev server.'
    )
  }
  const result = await response.json()
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('Invalid livestream service response.')
  if (!response.ok)
    throw new Error(
      typeof result.error === 'string'
        ? result.error
        : `Livestream request failed (HTTP ${response.status}).`
    )
  return result
}

export function downloadLivestreamFile(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
