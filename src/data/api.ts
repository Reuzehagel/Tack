import { sessionExpired } from './session'

// This tab, sent with each request, so the server's push (src/data/live.ts) skips telling it what it changed itself.
export const tab = Math.random().toString(36).slice(2)

// Calls the Worker's JSON API. A 401 sends the user to sign in; every failure throws the server's message.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // Lets a save finish while its page closes; browsers refuse it past 64 KB.
  const keepalive = typeof init?.body === 'string' && init.body.length <= 20_000
  const response = await fetch(path, { ...init, keepalive, headers: { 'content-type': 'application/json', 'x-tack-tab': tab } })
  const body = await response.json().catch(() => ({}))
  if (response.status === 401) sessionExpired()
  if (!response.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${response.status})`)
  return body as T
}
