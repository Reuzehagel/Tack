// Your own account: who you are, your picture, password and notification emails.
import { parseAccountPatch, parsePasswordChange } from '../account-input'
import { checkPassword, hashPassword } from '../auth'
import { canEmail } from '../email'
import { oneLine } from '../text'
import { emailSettingsOf, parseEmailSettings } from '../notification-email'
import { limited, sessionCookieFor } from './sign-in'
import { type Route, type User, error, readJson, userColumns } from './table'
import { storeUpload } from './uploads'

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

export const accountRoutes: Route[] = [
  [
    'GET',
    '/api/session',
    async ({ db, user }) => {
      const role = await db.prepare('SELECT is_admin AS admin FROM users WHERE id = ?').bind(user.id).first<{ admin: number }>()
      return Response.json({ ...user, admin: role?.admin === 1 })
    },
  ],

  [
    'PATCH',
    '/api/account',
    async ({ request, db, user }) => {
      const parsed = parseAccountPatch(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { name, avatarUrl } = parsed.value
      // Only the fields sent, so a name and a picture saved at the same moment both stay.
      const updated = await db
        .prepare(
          `UPDATE users SET name = coalesce(?, name), avatar_url = CASE WHEN ? THEN ? ELSE avatar_url END WHERE id = ? RETURNING ${userColumns}`,
        )
        .bind(name === undefined ? null : oneLine(name), avatarUrl !== undefined, avatarUrl ?? null, user.id)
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
      const refused = await limited(env, `password:${user.id}`)
      if (refused) return refused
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
]
