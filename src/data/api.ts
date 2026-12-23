import { bodyOf, failureOf, request, shownUserHeader } from './request'
import { sessionExpired } from './session'

// This tab, sent with each request, so the server's push (src/data/live.ts) skips telling it what it changed itself.
export const tab = Math.random().toString(36).slice(2)

// Calls the Worker's JSON API. A 401 sends the user to sign in; every failure throws a message to show.
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await request(path, { ...init, headers: { 'content-type': 'application/json', 'x-tack-tab': tab, ...shownUserHeader() } })
  if (response.status === 401) sessionExpired()
  if (!response.ok) throw new Error(await failureOf(response))
  return bodyOf<T>(response)
}
