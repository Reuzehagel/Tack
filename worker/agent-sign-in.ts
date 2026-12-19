// An agent trades its token for a browser session of its own, to see the live app (TCK-41). POST /api/agent-sign-in,
// with the token alone, answers a link to GET /api/sign-in/<code>, which sets the agent's session cookie, good for a
// day, and sends the browser on to /issues or a ?to= path on this site. The session can do nothing the token can't:
// revoking or replacing the token, or deleting the agent, bumps or drops its session version and signs it out.
import { AGENT_SESSION_DAYS, createSession, hashToken, newCode, sessionCookie } from './auth'
import { now } from './sql'

const notAgentToken = () => Response.json({ error: "Only an agent's token can make a sign-in link" }, { status: 403 })

export async function makeSignInLink(request: Request, db: D1Database, userId: string, origin: string) {
  // The token alone: authenticate takes a cookie too, so a person's browser could otherwise make links.
  if (!/^Bearer \S+$/i.test(request.headers.get('authorization') ?? '')) return notAgentToken()
  const code = newCode()
  const [, made] = await db.batch([
    db.prepare(`DELETE FROM agent_sign_in_codes WHERE expires_at <= ${now}`),
    db
      .prepare(
        `INSERT INTO agent_sign_in_codes (code_hash, user_id, session_version, expires_at)
         SELECT ?, id, session_version, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+60 seconds') FROM users WHERE id = ? AND is_agent = 1`,
      )
      .bind(await hashToken(code), userId),
  ])
  if (!made!.meta.changes) return notAgentToken()
  return Response.json({ url: `${origin}/api/sign-in/${code}` }, { status: 201 })
}

export async function openSignInLink(request: Request, db: D1Database, code: string, secret: string) {
  const url = new URL(request.url)
  // Same site only: a path, never another origin (//evil.example, /\evil.example and javascript: all resolve off it).
  const to = new URL(url.searchParams.get('to') ?? '/issues', url.origin)
  if (to.origin !== url.origin) return text(400, '?to= has to be a path on this site, like /issues/tck-3.')
  // Deleted as it's read, so two requests with one code can't both get a session.
  const found = await db
    .prepare(`DELETE FROM agent_sign_in_codes WHERE code_hash = ? AND expires_at > ${now} RETURNING user_id AS userId, session_version AS version`)
    .bind(await hashToken(code))
    .first<{ userId: string; version: number }>()
  const agent =
    found &&
    (await db
      .prepare('SELECT 1 FROM users WHERE id = ? AND is_agent = 1 AND token_hash IS NOT NULL AND session_version = ?')
      .bind(found.userId, found.version)
      .first())
  if (!agent) return text(404, 'This sign-in link was used, has expired or was revoked. Make a new one with `pnpm tack signin-link`.')
  const session = await createSession(found.userId, found.version, secret, Date.now(), AGENT_SESSION_DAYS)
  return new Response(null, {
    status: 303,
    headers: { location: to.pathname + to.search + to.hash, 'set-cookie': sessionCookie(session, AGENT_SESSION_DAYS), 'cache-control': 'no-store' },
  })
}

const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
