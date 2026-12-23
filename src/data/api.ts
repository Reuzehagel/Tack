import { bodyOf, failureOf, request, shownUserHeader } from './request'
import { sessionExpired } from './session'

// This tab, sent with each request, so the server's push (src/data/live.ts) skips telling it what it changed itself.
export const tab = Math.random().toString(36).slice(2)

// Calls the Worker's JSON API. A 401 sends the user to sign in; every failure throws a message to show.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // Lets a save finish while its page closes; browsers refuse it past 64 KB.
  const keepalive = typeof init?.body === 'string' && init.body.length <= 20_000
  const headers = { 'content-type': 'application/json', 'x-tack-tab': tab, ...shownUserHeader() }
  const response = await request(path, { ...init, keepalive, headers })
  if (response.status === 401) sessionExpired()
  if (!response.ok) throw new Error(await failureOf(response))
  return bodyOf<T>(response)
}
