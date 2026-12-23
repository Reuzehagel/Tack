// Accounts live in the users table (added with `pnpm add-user`). Sessions are signed cookies holding the user's id and
// session version, so there is no sessions table: bumping users.session_version signs out every cookie made before
// it, and changing the SESSION_SECRET secret signs everyone out. Agents use a token instead (`pnpm add-agent`).
// Scripts run this file directly in Node (scripts/add-user.ts), so it imports with extensions.
import { fromBase64, toBase64, toBase64Url, toHex } from './bytes.ts'

// Workers caps PBKDF2 at 100,000 iterations.
const ITERATIONS = 100_000
const SESSION_DAYS = 30
// An agent's browser session, from a sign-in link (worker/agent-sign-in.ts), lasts a day: Nick's call on TCK-41.
export const AGENT_SESSION_DAYS = 1
export const SESSION_COOKIE = 'tack_session'

const encoder = new TextEncoder()

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index++) difference |= a[index]! ^ b[index]!
  return difference === 0
}

async function pbkdf2(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256)
  return new Uint8Array(bits)
}

// Stored as pbkdf2:<iterations>:<salt>:<hash>, base64. No $ signs, which .env loaders would expand.
export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `pbkdf2:${ITERATIONS}:${toBase64(salt)}:${toBase64(await pbkdf2(password, salt, ITERATIONS))}`
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, iterations, salt, hash] = stored.split(':')
  if (scheme !== 'pbkdf2' || !salt || !hash) return false
  return sameBytes(await pbkdf2(password, fromBase64(salt), Number(iterations)), fromBase64(hash))
}

// Same cost as a real hash, checked when the email has no account, so an unknown email takes as long as a wrong password.
const NO_ACCOUNT = `pbkdf2:${ITERATIONS}:${'A'.repeat(22)}==:${'A'.repeat(43)}=`

// passwordHash is the stored hash, or null when the email has no account or the account can't sign in.
export async function checkPassword(password: string, passwordHash: string | null) {
  const ok = await verifyPassword(password, passwordHash ?? NO_ACCOUNT)
  return ok && passwordHash !== null
}

async function sign(secret: string, payload: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payload))))
}

// The cookie value is <user id>.<session version>.<expires>.<signature>. User ids never contain a dot.
// A cookie from before session versions (<user id>.<expires>.<signature>) has a part too few, so it's refused.
export async function createSession(userId: string, version: number, secret: string, now = Date.now(), days = SESSION_DAYS) {
  const expires = Math.floor(now / 1000) + days * 86_400
  return `${userId}.${version}.${expires}.${await sign(secret, `${userId}|${version}|${expires}`)}`
}

// Returns the cookie's user id and the session version it was made at, or undefined for a missing, expired or forged
// cookie. The caller compares the version with the user's current one.
export const verifySession = (value: string | undefined, secret: string, now = Date.now()) => verifyVersioned(value, '', secret, now)

// A password reset link's code, made by an admin (TCK-149): a session's shape, signed apart and good for a day. Setting
// the password bumps the session version, so the link works once; signing out everywhere, or a new password, ends it too.
export async function createResetCode(userId: string, version: number, secret: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + 86_400
  return `${userId}.${version}.${expires}.${await sign(secret, `reset|${userId}|${version}|${expires}`)}`
}

export const verifyResetCode = (value: string, secret: string, now = Date.now()) => verifyVersioned(value, 'reset|', secret, now)

async function verifyVersioned(value: string | undefined, purpose: string, secret: string, now: number) {
  const [userId, version, expires, signature, extra] = (value ?? '').split('.')
  if (!userId || !version || !expires || !signature || extra !== undefined || Number(expires) * 1000 < now) return undefined
  const expected = await sign(secret, `${purpose}${userId}|${version}|${expires}`)
  return sameBytes(encoder.encode(signature), encoder.encode(expected)) ? { userId, version: Number(version) } : undefined
}

// The state of a round trip through another site (GitHub's app and sign-in pages): <purpose>.<user id>.<expires>.<signature>,
// good for 10 minutes. The way back is a cross-site navigation, which carries no SameSite=Strict cookie, so the state
// says who started it.
export async function createState(purpose: string, userId: string, secret: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + 600
  return `${purpose}.${userId}.${expires}.${await sign(secret, `state|${purpose}|${userId}|${expires}`)}`
}

// The user id a state was made for, or undefined when it's for another purpose, expired or forged.
export async function verifyState(value: string | null, purpose: string, secret: string, now = Date.now()) {
  const [given, userId, expires, signature, extra] = (value ?? '').split('.')
  if (given !== purpose || !userId || !expires || !signature || extra !== undefined || Number(expires) * 1000 < now) return undefined
  const expected = await sign(secret, `state|${purpose}|${userId}|${expires}`)
  return sameBytes(encoder.encode(signature), encoder.encode(expected)) ? userId : undefined
}

// An agent's token: random enough that it needs no slow hash or rate limit, so it's stored as its SHA-256 alone.
export const newCode = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)))
export const newToken = () => `tack_${newCode()}`

export async function hashToken(token: string) {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(token)))
}

export const sessionCookie = (value: string, days = SESSION_DAYS) =>
  `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${days * 86_400}`

export const clearedSessionCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

// The state of a GitHub sign-in, kept by the browser that started it too, so a link sent to someone else can't attach
// their GitHub account to the sender's. Lax, not Strict: the way back is a navigation from github.com.
export const STATE_COOKIE = '__Host-tack_state'
export const stateCookie = (state: string) => `${STATE_COOKIE}=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`

export const readCookie = (request: Request, name: string) =>
  request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1]
