// Signing in and out, and what needs no session: the first account, joining from an invite and password reset links.
import { parseEmail, parseNewAccount, parsePasswordChange } from '../account-input'
import { openSignInLink } from '../agent-sign-in'
import {
  AGENT_SESSION_DAYS,
  SESSION_COOKIE,
  checkPassword,
  clearedSessionCookie,
  createSession,
  hashPassword,
  hashToken,
  readCookie,
  sessionCookie,
  verifyResetCode,
  verifySession,
} from '../auth'
import { now } from '../sql'
import { oneLine } from '../text'
import { devUser } from './dev'
import { type OpenRoute, type User, error, readJson, userColumns } from './table'

// The signed-in user, or the 401 to answer.
export async function authenticate(request: Request, env: Env): Promise<Response | User> {
  const db = env.DB
  // An agent's token (migration 0023). A wrong one is refused outright rather than falling back to a cookie.
  const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (bearer) {
    const agent = await db
      .prepare(`SELECT ${userColumns} FROM users WHERE token_hash = ?`)
      .bind(await hashToken(bearer))
      .first<User>()
    return agent ?? error(401, "That token isn't valid")
  }
  const session = await verifySession(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET)
  // Looked up on every request, so deleting a user, or bumping their session version, signs them out at once.
  const user =
    session &&
    (await db.prepare(`SELECT ${userColumns} FROM users WHERE id = ? AND session_version = ?`).bind(session.userId, session.version).first<User>())
  // The person the tab shows (src/data/request.ts). Another tab may have signed in as someone else since, and what this
  // one sends would be recorded as theirs.
  const shown = request.headers.get('x-tack-user')
  if (user && shown && shown !== user.id) return error(401, 'This browser is signed in as someone else now')
  return user || (await devUser(request, env)) || error(401, 'Sign in first')
}

// Sign-in's limit, per IP or another key, since each try costs a password hash: the 429 to answer, or null.
export const limited = async (env: Env, key: string) =>
  (await env.LOGIN_LIMIT.limit({ key })).success ? null : error(429, 'Too many attempts. Wait a minute and try again.')
const limitedByIp = (request: Request, env: Env) => limited(env, request.headers.get('cf-connecting-ip') ?? 'local')

// A new session cookie: 30 days for a person, a day for an agent.
export async function sessionCookieFor(env: Env, userId: string, version: number) {
  const agent = await env.DB.prepare('SELECT 1 FROM users WHERE id = ? AND is_agent = 1').bind(userId).first()
  const days = agent ? AGENT_SESSION_DAYS : undefined
  return sessionCookie(await createSession(userId, version, env.SESSION_SECRET, Date.now(), days), days)
}

type Account = User & { sessionVersion: number }
const accountColumns = `${userColumns}, session_version AS sessionVersion`
const signedIn = async (env: Env, { sessionVersion, ...user }: Account, status = 200) =>
  Response.json(user, { status, headers: { 'set-cookie': await sessionCookieFor(env, user.id, sessionVersion) } })

const nobodyCanSignIn = 'NOT EXISTS (SELECT 1 FROM users WHERE password_hash IS NOT NULL)'
// A new account also takes over one that can't sign in yet (a person with no password, never an agent) at the same email.
const claim = `ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash,
    is_admin = max(users.is_admin, excluded.is_admin)
  WHERE users.password_hash IS NULL AND users.is_agent = 0
  RETURNING ${accountColumns}`

// Once an account can sign in, an invite to its email is of no use.
const dropInvite = (db: D1Database, email: string) => db.prepare('DELETE FROM invites WHERE email = ?').bind(email).run()

// A link's code out of its path; one that isn't valid percent-encoding is no code Tack made.
const codeOf = (param: string) => {
  try {
    return decodeURIComponent(param)
  } catch {
    return ''
  }
}

const inviteGone = () => error(404, 'This invite has expired or was taken back. Ask for a new one.')
const resetGone = () => error(404, 'This reset link has expired or was used. Ask an admin for a new one.')

export const signInRoutes: OpenRoute[] = [
  [
    'POST',
    '/api/login',
    async ({ request, env, db }) => {
      const refused = await limitedByIp(request, env)
      if (refused) return refused
      const { email, password } = ((await readJson(request)) ?? {}) as { email?: unknown; password?: unknown }
      if (typeof email !== 'string' || typeof password !== 'string') return error(400, 'email and password are required')
      const found = await db
        .prepare(`SELECT ${accountColumns}, password_hash AS passwordHash FROM users WHERE email = ?`)
        .bind(email.trim())
        .first<Account & { passwordHash: string | null }>()
      if (!(await checkPassword(password, found?.passwordHash ?? null)) || !found) return error(401, 'Wrong email or password')
      const { passwordHash: _, ...account } = found
      return signedIn(env, account)
    },
  ],

  ['POST', '/api/logout', async () => new Response(null, { status: 204, headers: { 'set-cookie': clearedSessionCookie } })],

  ['GET', /^\/api\/sign-in\/([^/]+)$/, ({ request, env, db, params }) => openSignInLink(request, db, params[0]!, env.SESSION_SECRET)],

  [
    'GET',
    '/api/setup',
    async ({ db }) => {
      const { needed } = (await db.prepare(`SELECT ${nobodyCanSignIn} AS needed`).first<{ needed: number }>())!
      return Response.json({ needed: needed === 1 })
    },
  ],

  // The first account, an admin, while nobody can sign in. One statement, so two people setting up at once can't both get in.
  [
    'POST',
    '/api/setup',
    async ({ request, env, db }) => {
      const refused = await limitedByIp(request, env)
      if (refused) return refused
      const body = await readJson(request)
      const account = parseNewAccount(body)
      if (!account.ok) return error(400, account.error)
      const email = parseEmail(body)
      if (!email.ok) return error(400, email.error)
      const created = await db
        .prepare(`INSERT INTO users (id, email, name, password_hash, is_admin) SELECT ?, ?, ?, ?, 1 WHERE ${nobodyCanSignIn} ${claim}`)
        .bind(crypto.randomUUID(), email.value.email, oneLine(account.value.name), await hashPassword(account.value.password))
        .first<Account>()
      if (!created) return error(409, 'Tack is already set up. Sign in instead.')
      await dropInvite(db, created.email)
      return signedIn(env, created, 201)
    },
  ],

  [
    'GET',
    /^\/api\/join\/([^/]+)$/,
    async ({ db, params }) => {
      const found = await db
        .prepare(`SELECT email FROM invites WHERE token_hash = ? AND expires_at > ${now}`)
        .bind(await hashToken(codeOf(params[0]!)))
        .first()
      return found ? Response.json(found) : inviteGone()
    },
  ],

  [
    'POST',
    '/api/join',
    async ({ request, env, db }) => {
      const refused = await limitedByIp(request, env)
      if (refused) return refused
      const body = await readJson(request)
      const account = parseNewAccount(body)
      if (!account.ok) return error(400, account.error)
      const { token } = body as { token?: unknown }
      if (typeof token !== 'string') return error(400, 'token is required')
      const tokenHash = await hashToken(token)
      const created = await db
        .prepare(
          `INSERT INTO users (id, email, name, password_hash) SELECT ?, email, ?, ? FROM invites WHERE token_hash = ? AND expires_at > ${now} ${claim}`,
        )
        .bind(crypto.randomUUID(), oneLine(account.value.name), await hashPassword(account.value.password), tokenHash)
        .first<Account>()
      // No row: no such invite, or its email got an account that can sign in since.
      if (!created) return inviteGone()
      await dropInvite(db, created.email)
      return signedIn(env, created, 201)
    },
  ],

  // Who a reset link (POST /api/members/:id/reset-link) is for.
  [
    'GET',
    /^\/api\/reset\/([^/]+)$/,
    async ({ env, db, params }) => {
      const signed = await verifyResetCode(codeOf(params[0]!), env.SESSION_SECRET)
      const found =
        signed &&
        (await db
          .prepare('SELECT email FROM users WHERE id = ? AND session_version = ? AND is_agent = 0')
          .bind(signed.userId, signed.version)
          .first())
      return found ? Response.json(found) : resetGone()
    },
  ],

  // Sets the password a reset link is for, which signs out every other session, and signs this browser in.
  [
    'POST',
    '/api/reset',
    async ({ request, env, db }) => {
      const refused = await limitedByIp(request, env)
      if (refused) return refused
      const { code, password } = ((await readJson(request)) ?? {}) as { code?: unknown; password?: unknown }
      if (typeof code !== 'string' || typeof password !== 'string') return error(400, 'code and password are required')
      const parsed = parsePasswordChange({ currentPassword: '', newPassword: password })
      if (!parsed.ok) return error(400, parsed.error)
      const signed = await verifyResetCode(code, env.SESSION_SECRET)
      if (!signed) return resetGone()
      // The version in the WHERE makes the link work once.
      const account = await db
        .prepare(
          `UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ? AND session_version = ? AND is_agent = 0
           RETURNING ${accountColumns}`,
        )
        .bind(await hashPassword(parsed.value.newPassword), signed.userId, signed.version)
        .first<Account>()
      if (!account) return resetGone()
      await dropInvite(db, account.email)
      return signedIn(env, account)
    },
  ],
]
