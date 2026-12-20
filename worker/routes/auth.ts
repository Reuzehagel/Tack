// Signing in and up, your own account, invites, password reset links and Settings → Members.
import {
  SESSION_COOKIE,
  checkPassword,
  clearedSessionCookie,
  createResetCode,
  createSession,
  hashPassword,
  hashToken,
  newToken,
  readCookie,
  sessionCookie,
  verifyResetCode,
  verifySession,
} from '../auth'
import { emailSettingsOf, parseEmailSettings } from '../notification-email'
import { parseAccountPatch, parseEmail, parseNewAccount, parsePasswordChange } from '../account-input'
import { canEmail, sendEmail } from '../email'
import { publicOrigin } from '../github-app'
import { withdrawAskedOf } from '../questions'
import { now } from '../sql'
import { devUser } from './dev'
import { type Route, type User, error, readJson, userColumns } from './table'
import { storeUpload } from './uploads'

// Answers sign-in and sign-out, or returns the signed-in user for every other route (a Response when there is none).
export async function authenticate(request: Request, env: Env, path: string): Promise<Response | User> {
  const db = env.DB
  if (path === '/api/login' && request.method === 'POST') {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'
    if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return error(429, 'Too many attempts. Wait a minute and try again.')
    const body = (await readJson(request)) as { email?: unknown; password?: unknown } | undefined
    const { email, password } = body ?? {}
    if (typeof email !== 'string' || typeof password !== 'string') return error(400, 'email and password are required')
    const user = await db
      .prepare(`SELECT ${userColumns}, password_hash AS passwordHash, session_version AS sessionVersion FROM users WHERE email = ?`)
      .bind(email.trim())
      .first<User & { passwordHash: string | null; sessionVersion: number }>()
    if (!(await checkPassword(password, user?.passwordHash ?? null)) || !user) return error(401, 'Wrong email or password')
    const { passwordHash: _, sessionVersion, ...signedIn } = user
    return Response.json(signedIn, { headers: { 'set-cookie': await sessionCookieFor(env, user.id, sessionVersion) } })
  }
  if (path === '/api/logout' && request.method === 'POST') {
    return new Response(null, { status: 204, headers: { 'set-cookie': clearedSessionCookie } })
  }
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
  return user || (await devUser(request, env)) || error(401, 'Sign in first')
}

// Makes an account with no session: the first one, while nobody can sign in, or one from an invite. Both also take
// over an account that can't sign in yet (a person with no password, never an agent) at the same email.
export async function signUpRoutes(request: Request, env: Env, path: string): Promise<Response | null> {
  const db = env.DB
  const nobodyCanSignIn = 'NOT EXISTS (SELECT 1 FROM users WHERE password_hash IS NOT NULL)'
  if (path === '/api/setup' && request.method === 'GET') {
    const { needed } = (await db.prepare(`SELECT ${nobodyCanSignIn} AS needed`).first<{ needed: number }>())!
    return Response.json({ needed: needed === 1 })
  }
  const invite = path.match(/^\/api\/join\/([^/]+)$/)
  if (invite && request.method === 'GET') {
    const found = await db
      .prepare(`SELECT email FROM invites WHERE token_hash = ? AND expires_at > ${now}`)
      .bind(await hashToken(decodeURIComponent(invite[1]!)))
      .first()
    return found ? Response.json(found) : error(404, 'This invite has expired or was taken back. Ask for a new one.')
  }
  const reset = path.match(/^\/api\/reset\/([^/]+)$/)
  if (reset && request.method === 'GET') {
    const signed = await verifyResetCode(decodeURIComponent(reset[1]!), env.SESSION_SECRET)
    const found =
      signed &&
      (await db.prepare('SELECT email FROM users WHERE id = ? AND session_version = ? AND is_agent = 0').bind(signed.userId, signed.version).first())
    return found ? Response.json(found) : error(404, resetGone)
  }
  if (path === '/api/reset' && request.method === 'POST') return resetPassword(request, env)
  if (!((path === '/api/setup' || path === '/api/join') && request.method === 'POST')) return null

  // Sign-in's limit, per IP: each try costs a password hash.
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return error(429, 'Too many attempts. Wait a minute and try again.')
  const body = await readJson(request)
  const account = parseNewAccount(body)
  if (!account.ok) return error(400, account.error)
  const { name, password } = account.value
  const claim = `ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash,
      is_admin = max(users.is_admin, excluded.is_admin)
    WHERE users.password_hash IS NULL AND users.is_agent = 0
    RETURNING ${userColumns}, session_version AS sessionVersion`

  let created: (User & { sessionVersion: number }) | null
  if (path === '/api/setup') {
    const email = parseEmail(body)
    if (!email.ok) return error(400, email.error)
    // One statement, so two people setting up at once can't both get in. The first account is an admin.
    created = await db
      .prepare(`INSERT INTO users (id, email, name, password_hash, is_admin) SELECT ?, ?, ?, ?, 1 WHERE ${nobodyCanSignIn} ${claim}`)
      .bind(crypto.randomUUID(), email.value.email, name, await hashPassword(password))
      .first()
    if (!created) return error(409, 'Tack is already set up. Sign in instead.')
  } else {
    const { token } = (body ?? {}) as { token?: unknown }
    if (typeof token !== 'string') return error(400, 'token is required')
    const tokenHash = await hashToken(token)
    created = await db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash) SELECT ?, email, ?, ? FROM invites WHERE token_hash = ? AND expires_at > ${now} ${claim}`,
      )
      .bind(crypto.randomUUID(), name, await hashPassword(password), tokenHash)
      .first()
    // No row: no such invite, or its email got an account that can sign in since.
    if (!created) return error(404, 'This invite has expired or was taken back. Ask for a new one.')
    await db.prepare('DELETE FROM invites WHERE token_hash = ?').bind(tokenHash).run()
  }
  const { sessionVersion, ...signedIn } = created
  return Response.json(signedIn, { status: 201, headers: { 'set-cookie': await sessionCookieFor(env, created.id, sessionVersion) } })
}

const resetGone = 'This reset link has expired or was used. Ask an admin for a new one.'

// Sets the password a reset link (POST /api/members/:id/reset-link) is for, which signs out every other session, and
// signs this browser in.
async function resetPassword(request: Request, env: Env) {
  // Sign-in's limit, per IP: each try costs a password hash.
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return error(429, 'Too many attempts. Wait a minute and try again.')
  const { code, password } = ((await readJson(request)) ?? {}) as { code?: unknown; password?: unknown }
  if (typeof code !== 'string' || typeof password !== 'string') return error(400, 'code and password are required')
  const parsed = parsePasswordChange({ currentPassword: '', newPassword: password })
  if (!parsed.ok) return error(400, parsed.error)
  const signed = await verifyResetCode(code, env.SESSION_SECRET)
  if (!signed) return error(404, resetGone)
  // The version in the WHERE makes the link work once.
  const user = await env.DB.prepare(
    `UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE id = ? AND session_version = ? AND is_agent = 0
     RETURNING ${userColumns}, session_version AS sessionVersion`,
  )
    .bind(await hashPassword(parsed.value.newPassword), signed.userId, signed.version)
    .first<User & { sessionVersion: number }>()
  if (!user) return error(404, resetGone)
  const { sessionVersion, ...signedIn } = user
  return Response.json(signedIn, { headers: { 'set-cookie': await sessionCookieFor(env, user.id, sessionVersion) } })
}

const sessionCookieFor = async (env: Env, userId: string, version: number) => sessionCookie(await createSession(userId, version, env.SESSION_SECRET))

// Bumps the user's session version, which signs out every cookie they hold, and gives this browser a new one.
// A new password hash, when given, is saved in the same UPDATE.
async function signOutOthers(env: Env, userId: string, passwordHash: string | null = null) {
  const { sessionVersion } = (await env.DB.prepare(
    `UPDATE users SET password_hash = coalesce(?, password_hash), session_version = session_version + 1
     WHERE id = ? RETURNING session_version AS sessionVersion`,
  )
    .bind(passwordHash, userId)
    .first<{ sessionVersion: number }>())!
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookieFor(env, userId, sessionVersion) } })
}

const inviteColumns = 'id, email, invited_by AS invitedBy, created_at AS createdAt, expires_at AS expiresAt'

export const authRoutes: Route[] = [
  [
    'PATCH',
    '/api/account',
    async ({ request, db, user }) => {
      const parsed = parseAccountPatch(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { name = user.name, avatarUrl = user.avatarUrl } = parsed.value
      const updated = await db
        .prepare(`UPDATE users SET name = ?, avatar_url = ? WHERE id = ? RETURNING ${userColumns}`)
        .bind(name, avatarUrl, user.id)
        .first<User>()
      return Response.json(updated)
    },
  ],

  // Your picture as the raw request body, stored as any upload is (the sweep keeps it while it's someone's picture);
  // the answer is you, as PATCH /api/account answers. Not through that route's body: avatarUrl there is an https link.
  [
    'POST',
    '/api/account/avatar',
    async ({ request, env, db, user }) => {
      const stored = await storeUpload(request, env, user.id)
      if (stored instanceof Response) return stored
      return Response.json(
        await db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ? RETURNING ${userColumns}`).bind(stored, user.id).first<User>(),
      )
    },
  ],

  [
    'POST',
    '/api/account/password',
    async ({ request, env, db, user }) => {
      // Sign-in's limit, keyed by account: a stolen session can't guess the password faster than the login page can.
      if (!(await env.LOGIN_LIMIT.limit({ key: `password:${user.id}` })).success) {
        return error(429, 'Too many attempts. Wait a minute and try again.')
      }
      const parsed = parsePasswordChange(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const stored = await db
        .prepare('SELECT password_hash AS passwordHash FROM users WHERE id = ?')
        .bind(user.id)
        .first<{ passwordHash: string | null }>()
      // 403, not 401: the app treats any 401 as signed out.
      if (!(await checkPassword(parsed.value.currentPassword, stored?.passwordHash ?? null))) {
        return error(403, 'Your current password is wrong.')
      }
      return signOutOthers(env, user.id, await hashPassword(parsed.value.newPassword))
    },
  ],

  ['POST', '/api/account/sign-out-others', ({ env, user }) => signOutOthers(env, user.id)],

  [
    'GET',
    '/api/invites',
    async ({ db }) => Response.json((await db.prepare(`SELECT ${inviteColumns} FROM invites ORDER BY created_at DESC`).all()).results),
  ],

  // Whether Tack can send email, so the app shows email UI only then.
  ['GET', '/api/email', async ({ env }) => Response.json({ enabled: canEmail(env) })],

  // Your three notification emails (worker/notification-email.ts), and whether Tack can send them at all.
  [
    'GET',
    '/api/account/email',
    async ({ env, db, user }) => {
      const row = await db.prepare('SELECT email_settings AS settings FROM users WHERE id = ?').bind(user.id).first<{ settings: string | null }>()
      return Response.json({ enabled: canEmail(env), ...emailSettingsOf(row?.settings ?? null) })
    },
  ],
  [
    'PUT',
    '/api/account/email',
    async ({ request, env, db, user }) => {
      const parsed = parseEmailSettings(await readJson(request))
      if (!parsed) return error(400, 'Send question, mention or assigned, each true or false')
      const row = await db
        .prepare("UPDATE users SET email_settings = json_patch(coalesce(email_settings, '{}'), ?) WHERE id = ? RETURNING email_settings AS settings")
        .bind(JSON.stringify(parsed), user.id)
        .first<{ settings: string }>()
      return Response.json({ enabled: canEmail(env), ...emailSettingsOf(row!.settings) })
    },
  ],

  // A link for one email, good for 7 days, answered once with its token, and emailed to them when Tack can send email
  // (sent says whether it went). The same email again gets a new link and the old one stops working. An email whose
  // account can already sign in (or an agent's) is a 409.
  [
    'POST',
    '/api/invites',
    async ({ request, env, db, user }) => {
      const parsed = parseEmail(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { email } = parsed.value
      const taken = await db.prepare('SELECT 1 FROM users WHERE email = ? AND (password_hash IS NOT NULL OR is_agent = 1)').bind(email).first()
      if (taken) return error(409, `${email} already has an account`)
      const token = newToken()
      const invite = await db
        .prepare(
          `INSERT INTO invites (id, email, token_hash, invited_by, expires_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'))
           ON CONFLICT (email) DO UPDATE SET token_hash = excluded.token_hash, invited_by = excluded.invited_by,
             created_at = excluded.created_at, expires_at = excluded.expires_at
           RETURNING ${inviteColumns}`,
        )
        .bind(crypto.randomUUID(), email, await hashToken(token), user.id)
        .first()
      if (!canEmail(env)) return Response.json({ invite, token, sent: false }, { status: 201 })
      const url = `${publicOrigin(request)}/join/${token}`
      try {
        await sendEmail(env, {
          to: email,
          subject: `${user.name} invited you to Tack`,
          text: `${user.name} invited you to Tack. Pick your name and password here:\n\n${url}\n\nThe link works for 7 days.\n`,
        })
        return Response.json({ invite, token, sent: true }, { status: 201 })
      } catch (cause) {
        // The invite stands: the inviter gets the link to send themselves.
        console.error(`Couldn't email the invite to ${email}`, cause)
        return Response.json({ invite, token, sent: false, emailError: (cause as Error).message }, { status: 201 })
      }
    },
  ],

  [
    'DELETE',
    /^\/api\/invites\/([^/]+)$/,
    async ({ db, params: [id] }) => {
      const deleted = await db.prepare('DELETE FROM invites WHERE id = ? RETURNING id').bind(id).first()
      return deleted ? new Response(null, { status: 204 }) : error(404, 'No such invite')
    },
  ],

  // Everyone in the workspace for Settings → Members. An agent's email is a placeholder, so it has none here.
  [
    'GET',
    '/api/members',
    async ({ db }) => {
      const { results } = await db
        .prepare(
          `SELECT id, name, CASE WHEN is_agent = 1 THEN NULL ELSE email END AS email, avatar_url AS avatarUrl, is_agent AS agent,
             is_admin AS admin, coalesce(password_hash, token_hash) IS NOT NULL AS canSignIn, created_at AS createdAt
           FROM users ORDER BY is_agent, name`,
        )
        .all<{ agent: number; admin: number; canSignIn: number }>()
      return Response.json(
        results.map((member) => ({ ...member, agent: member.agent === 1, admin: member.admin === 1, canSignIn: member.canSignIn === 1 })),
      )
    },
  ],

  // Grants the admin role ({ admin: true }) or takes it away. Never to an agent, and never from the last admin.
  [
    'PATCH',
    /^\/api\/members\/([^/]+)$/,
    async ({ request, db, params: [id] }) => {
      const { admin } = ((await readJson(request)) ?? {}) as { admin?: unknown }
      if (typeof admin !== 'boolean') return error(400, 'admin must be true or false')
      const target = await db.prepare('SELECT is_agent AS agent FROM users WHERE id = ?').bind(id).first<{ agent: number }>()
      if (!target) return error(404, 'No such account')
      if (target.agent) return error(400, "An agent can't be an admin")
      // One statement, so two admins taking the role from each other at once can't leave none.
      const changed = await db
        .prepare('UPDATE users SET is_admin = ? WHERE id = ? AND (? = 1 OR EXISTS (SELECT 1 FROM users WHERE is_admin = 1 AND id != ?)) RETURNING id')
        .bind(Number(admin), id, Number(admin), id)
        .first()
      return changed ? new Response(null, { status: 204 }) : error(409, 'Make someone else an admin first')
    },
  ],

  // A one-time link (/reset/:code) that sets a person's password, good for a day, answered once with its code. Only the
  // code holds it, so a new link doesn't end an older one; using either ends both.
  [
    'POST',
    /^\/api\/members\/([^/]+)\/reset-link$/,
    async ({ env, db, params: [id] }) => {
      const target = await db
        .prepare('SELECT is_agent AS agent, session_version AS version FROM users WHERE id = ?')
        .bind(id)
        .first<{ agent: number; version: number }>()
      if (!target) return error(404, 'No such account')
      if (target.agent) return error(400, 'An agent signs in with a token, not a password')
      return Response.json({ code: await createResetCode(id!, target.version, env.SESSION_SECRET) }, { status: 201 })
    },
  ],

  // Deletes an account: it's signed out at once, its issues go unassigned and its Inbox and reactions go with it.
  // Its comments, activity and documents stay, shown as by "Someone". Not yourself: whoever deletes is an admin, so one stays.
  [
    'DELETE',
    /^\/api\/members\/([^/]+)$/,
    async ({ db, user, params }) => {
      const id = params[0]!
      if (id === user.id) return error(400, "You can't delete your own account")
      const results = await db.batch([
        db.prepare('UPDATE issues SET assignee_id = NULL WHERE assignee_id = ?').bind(id),
        db.prepare('DELETE FROM notifications WHERE user_id = ?').bind(id),
        db.prepare('DELETE FROM comment_reactions WHERE user_id = ?').bind(id),
        db.prepare('DELETE FROM users WHERE id = ? RETURNING id').bind(id),
        withdrawAskedOf(db, id, user.id),
      ])
      if (results[3]!.results.length === 0) return error(404, 'No such account')
      return new Response(null, { status: 204 })
    },
  ],
]
