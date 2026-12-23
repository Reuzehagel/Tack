import { baseHeader, textVersion } from '../../worker/text-version'
import { bodyOf, failureOf, request, shownUserHeader } from './request'
import { sessionExpired } from './session'

// This tab, sent with each request, so the server's push (src/data/live.ts) skips telling it what it changed itself.
export const tab = Math.random().toString(36).slice(2)

// A save refused because the text it started from had changed. current: the text stored now.
export class TextChanged extends Error {
  readonly current: string
  constructor(message: string, current: string) {
    super(message)
    this.current = current
  }
}

// The header that makes a save of a whole text fail with TextChanged once the stored one is no longer `base`.
export const startedFrom = (field: string, base: string) => ({ [baseHeader]: `${field} ${textVersion(base)}` })

// Calls the Worker's JSON API. A 401 sends the user to sign in; every failure throws a message to show.
export async function api<T>(path: string, init?: RequestInit & { headers?: Record<string, string> }): Promise<T> {
  // Lets a save finish while its page closes; browsers refuse it past 64 KB.
  const keepalive = typeof init?.body === 'string' && init.body.length <= 20_000
  const headers = { 'content-type': 'application/json', 'x-tack-tab': tab, ...shownUserHeader(), ...init?.headers }
  const response = await request(path, { ...init, keepalive, headers })
  if (response.status === 401) sessionExpired()
  if (response.status === 409) {
    const answer = (await response
      .clone()
      .json()
      .catch(() => null)) as { error: string; current?: string } | null
    if (answer?.current !== undefined) throw new TextChanged(answer.error, answer.current)
  }
  if (!response.ok) throw new Error(await failureOf(response))
  return bodyOf<T>(response)
}
