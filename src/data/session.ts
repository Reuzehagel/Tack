import { draftsBelongTo, endDrafts } from '@/design-system/kept-drafts'
import { problemCookie } from '../../worker/links'
import { localPath } from '../../worker/local-path'
import { plainWords } from './plain-words'
import { bodyOf, failureOf, request, setShownUser } from './request'
import { forgetParts, rememberParts } from './saved-issues'

// The session lives in an HttpOnly cookie the Worker sets; the app only asks who it belongs to.
export type SignedInUser = { id: string; email: string; name: string; avatarUrl: string | null; admin: boolean }

let user: SignedInUser | undefined

function setUser(next: SignedInUser | undefined) {
  user = next
  setShownUser(next?.id)
  if (!next) return
  draftsBelongTo(next.id)
  rememberParts()
}

// Couldn't tell whether anyone is signed in, with a message to show: not the same as nobody (src/routes/-auth-card.tsx).
export class SessionUnknown extends Error {}

// Who the cookie belongs to, or undefined for nobody.
async function askWho() {
  try {
    const response = await request('/api/session')
    if (response.status === 401) return undefined
    if (!response.ok) throw new Error(await failureOf(response))
    return await bodyOf<SignedInUser>(response)
  } catch (cause) {
    throw new SessionUnknown((cause as Error).message)
  }
}

export async function hasSession() {
  if (!user) {
    setUser(await askWho())
    if (!user) await forgetParts()
  }
  return user !== undefined
}

// The signed-in user. Only valid inside the app shell, which `_app.tsx` lets render only after hasSession().
export function getMe(): SignedInUser {
  if (!user) throw new Error('getMe() called before the session loaded')
  return user
}

// Each resolves to an error message, or undefined once signed in.
export const signIn = (email: string, password: string) => startSession('/api/login', { email, password })
// The first account, while nobody can sign in yet.
export const setUp = (email: string, name: string, password: string) => startSession('/api/setup', { email, name, password })
export const join = (token: string, name: string, password: string) => startSession('/api/join', { token, name, password })
// A reset link's new password (Settings → Members makes the link).
export const resetPassword = (code: string, password: string) => startSession('/api/reset', { code, password })

async function startSession(path: string, body: object): Promise<string | undefined> {
  try {
    const response = await request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) return plainWords(await failureOf(response))
    // Signed in: hasSession() then asks /api/session, the one answer that says whether you're an admin.
    setUser(undefined)
    return undefined
  } catch (cause) {
    return (cause as Error).message
  }
}

// Whether this server has nobody who can sign in yet, so the login page offers to make the first account.
export const setupNeeded = () =>
  fetch('/api/setup')
    .then((response) => response.json() as Promise<{ needed?: boolean }>)
    .then((answer) => answer.needed === true)
    .catch(() => false)

// The email an invite or a reset link is for. 'dead' when the link has expired, was used or was taken back; 'unknown' when
// that couldn't be checked.
export type LinkEmail = { email: string } | 'dead' | 'unknown'
export async function linkEmail(link: 'join' | 'reset', code: string): Promise<LinkEmail> {
  try {
    const response = await request(`/api/${link}/${encodeURIComponent(code)}`)
    if (response.status === 404) return 'dead'
    return response.ok ? await bodyOf<{ email: string }>(response) : 'unknown'
  } catch {
    return 'unknown'
  }
}

// A full page load to the login page, which drops everything held in memory. The browser may still keep this page to show
// on Back, so it's blanked first.
let left = false
function leave(to: string) {
  left = true
  document.documentElement.hidden = true
  window.location.assign(to)
}

export async function signOut() {
  await fetch('/api/logout', { method: 'POST' }).catch(() => undefined)
  endDrafts()
  await forgetParts()
  leave('/login')
}

// The login page's search for coming back to a page afterwards, left out for the page signing in opens anyway.
export const backTo = (href: string): { to?: string } => (href === '/issues' ? {} : { to: href })

// Where the login page goes once signed in: its `to` when that's a page of this app, else the issues.
export const afterSignIn = (to: string | undefined) => (to === undefined ? undefined : localPath(to, window.location.origin)) ?? '/issues'

export function sessionExpired() {
  const { pathname, search, hash } = window.location
  const { to } = backTo(pathname + search + hash)
  leave(`/login?${new URLSearchParams({ ended: 'true', ...(to && { to }) })}`)
}

// Back and Forward can bring a page back as it was left, from memory: load it again when that was by signing out, or when
// its person is no longer the one signed in.
export function reloadStalePages() {
  window.addEventListener('pageshow', async ({ persisted }) => {
    if (!persisted) return
    if (left) return window.location.reload()
    const shown = user?.id
    const now = await askWho().catch(() => user)
    if (now?.id !== shown) window.location.reload()
  })
}

// The address without an `error` that GitHub's way back (worker/routes/github.ts) didn't put there, or undefined when it
// has none: the app shows that text as its own, and anyone can write a link.
export function withoutForgedError(href: string) {
  const url = new URL(href, window.location.origin)
  const error = url.searchParams.get('error')
  if (error === null || document.cookie.split('; ').includes(`${problemCookie}=${encodeURIComponent(error)}`)) return undefined
  url.searchParams.delete('error')
  return url.pathname + url.search + url.hash
}

// After a settings page saves a change, so getMe() returns it at once.
export const setMe = (saved: Omit<SignedInUser, 'admin'>) => setUser({ ...getMe(), ...saved })
