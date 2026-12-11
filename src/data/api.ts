import { sessionExpired } from './session'

// Calls the Worker's JSON API. A 401 sends the user to sign in; any other failure throws the server's message.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } })
  const body = await response.json().catch(() => ({}))
  if (response.status === 401) sessionExpired()
  if (!response.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${response.status})`)
  return body as T
}
