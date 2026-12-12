// The session lives in an HttpOnly cookie the Worker sets; the app only asks who it belongs to.
export type SignedInUser = { id: string; email: string; name: string; avatarUrl: string | null }

let user: SignedInUser | null | undefined

export async function hasSession() {
  user ??= await fetch('/api/session')
    .then((response) => (response.ok ? (response.json() as Promise<SignedInUser>) : null))
    .catch(() => null)
  return user !== null
}

// The signed-in user. Only valid inside the app shell, which `_app.tsx` lets render only after hasSession().
export function getMe(): SignedInUser {
  if (!user) throw new Error('getMe() called before the session loaded')
  return user
}

// Resolves to an error message, or undefined once signed in.
export async function signIn(email: string, password: string): Promise<string | undefined> {
  const response = await fetch('/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  }).catch(() => undefined)
  if (!response) return "Couldn't reach the server. Check your connection and try again."
  if (response.ok) {
    user = (await response.json()) as SignedInUser
    return undefined
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string }
  return body.error ?? 'Sign-in failed. Try again.'
}

// A full page load afterwards drops everything held in memory.
export async function signOut() {
  await fetch('/api/logout', { method: 'POST' }).catch(() => undefined)
  window.location.assign('/login')
}

export function sessionExpired() {
  user = null
  window.location.assign('/login')
}

// After the account page saves a change, so getMe() returns it at once.
export const setMe = (saved: SignedInUser) => (user = saved)
