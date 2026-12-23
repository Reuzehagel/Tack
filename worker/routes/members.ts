// Settings → Members: everyone, invites, the admin role, password reset links and deleting an account.
import { parseEmail } from '../account-input'
import { createResetCode, hashToken, newToken } from '../auth'
import { canEmail, sendEmail } from '../email'
import { publicOrigin } from '../links'
import { withdrawAskedOf } from '../questions'
import { oneLine } from '../text'
import { type Route, error, readJson } from './table'

const inviteColumns = 'id, email, invited_by AS invitedBy, created_at AS createdAt, expires_at AS expiresAt'

// Commas, brackets and the like end or split an address in an email's To header, so mail to one couldn't arrive.
const mailable = (email: string) => !/[()<>[\]:;,\\"]/.test(email)

// Another admin than the one bound here, who can sign in: one without a password couldn't invite or help anyone.
const anotherAdmin = 'EXISTS (SELECT 1 FROM users WHERE is_admin = 1 AND password_hash IS NOT NULL AND id != ?)'
const lastAdmin = () => error(409, 'Make someone else who can sign in an admin first')

export const memberRoutes: Route[] = [
  [
    'GET',
    '/api/invites',
    async ({ db }) => Response.json((await db.prepare(`SELECT ${inviteColumns} FROM invites ORDER BY created_at DESC`).all()).results),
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
      if (!mailable(email)) return error(400, "That doesn't look like an email address.")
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
          subject: `${oneLine(user.name)} invited you to Tack`,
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

  // Grants the admin role ({ admin: true }) or takes it away. Never to an agent, and never from the last admin who can sign in.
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
        .prepare(`UPDATE users SET is_admin = ? WHERE id = ? AND (? = 1 OR ${anotherAdmin}) RETURNING id`)
        .bind(Number(admin), id, Number(admin), id)
        .first()
      return changed ? new Response(null, { status: 204 }) : lastAdmin()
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
  // Its comments, activity and documents stay, shown as by "Someone". A pending invite to its email goes too, or it would bring them back.
  [
    'DELETE',
    /^\/api\/members\/([^/]+)$/,
    async ({ db, user, params }) => {
      const id = params[0]!
      if (id === user.id) return error(400, "You can't delete your own account")
      const target = await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(id).first()
      if (!target) return error(404, 'No such account')
      // Whoever deletes is an admin, but two may delete each other at once. Taking the role first, in one statement, lets
      // only one of them through.
      const removable = await db
        .prepare(`UPDATE users SET is_admin = 0 WHERE id = ? AND (is_admin = 0 OR ${anotherAdmin}) RETURNING id`)
        .bind(id, id)
        .first()
      if (!removable) return lastAdmin()
      await db.batch([
        db.prepare('DELETE FROM invites WHERE email = (SELECT email FROM users WHERE id = ?)').bind(id),
        db.prepare('UPDATE issues SET assignee_id = NULL WHERE assignee_id = ?').bind(id),
        db.prepare('DELETE FROM notifications WHERE user_id = ?').bind(id),
        db.prepare('DELETE FROM comment_reactions WHERE user_id = ?').bind(id),
        db.prepare('DELETE FROM users WHERE id = ?').bind(id),
        withdrawAskedOf(db, id, user.id),
      ])
      return new Response(null, { status: 204 })
    },
  ],
]
