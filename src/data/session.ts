// The session lives in an HttpOnly cookie the Worker sets; the app only asks who it belongs to.
export type SignedInUser = { id: string; email: string; name: string; avatarUrl: string | null; admin: boolean }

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

// Each resolves to an error message, or undefined once signed in.
export const signIn = (email: string, password: string) => startSession('/api/login', { email, password })
// The first account, while nobody can sign in yet.
export const setUp = (email: string, name: string, password: string) => startSession('/api/setup', { email, name, password })
export const join = (token: string, name: string, password: string) => startSession('/api/join', { token, name, password })
// A reset link's new password (Settings → Members makes the link).
export const resetPassword = (code: string, password: string) => startSession('/api/reset', { code, password })

async function startSession(path: string, body: object): Promise<string | undefined> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined)
  if (!response) return "Couldn't reach the server. Check your connection and try again."
  // Signed in: hasSession() then asks /api/session, the one answer that says whether you're an admin.
  if (response.ok) {
    user = undefined
    return undefined
  }
  const answer = (await response.json().catch(() => ({}))) as { error?: string }
  return answer.error ?? 'Something went wrong. Try again.'
}

// Whether this server has nobody who can sign in yet, so the login page offers to make the first account.
export const setupNeeded = () =>
  fetch('/api/setup')
    .then((response) => response.json() as Promise<{ needed?: boolean }>)
    .then((answer) => answer.needed === true)
    .catch(() => false)

// The email an invite is for, or null when the link has expired or was taken back.
export const invitedEmail = (token: string) =>
  fetch(`/api/join/${encodeURIComponent(token)}`)
    .then((response) => (response.ok ? (response.json() as Promise<{ email: string }>) : null))
    .then((answer) => answer?.email ?? null)
    .catch(() => null)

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
export const setMe = (saved: Omit<SignedInUser, 'admin'>) => (user = { ...getMe(), ...saved })

// The email a reset link is for, or null when it has expired or was used.
export const resetEmail = (code: string) =>
  fetch(`/api/reset/${encodeURIComponent(code)}`)
    .then((response) => (response.ok ? (response.json() as Promise<{ email: string }>) : null))
    .then((answer) => answer?.email ?? null)
    .catch(() => null)
