// Agents (migration 0024) in Settings → Agents: their tokens, webhooks (0029) and pictures. Signing an agent's browser
// in is worker/agent-sign-in.ts.
import { parseAccountPatch } from '../account-input'
import { newWebhookSecret, parseWebhookUrl } from '../agent-webhooks'
import { hashToken, newToken } from '../auth'
import { oneLine } from '../text'
import { localDev } from './dev'
import { type Context, type Route, error, readJson } from './table'
import { storeUpload } from './uploads'

// A new token replaces the agent's old one (POST), or the agent loses its token (DELETE) and stays as a person.
// Either bumps its session version, which signs out its browser sessions (worker/agent-sign-in.ts).
async function agentToken({ request, db, params }: Context) {
  const token = request.method === 'POST' ? newToken() : null
  const changed = await db
    .prepare('UPDATE users SET token_hash = ?, session_version = session_version + 1 WHERE id = ? AND is_agent = 1 RETURNING id')
    .bind(token && (await hashToken(token)), params[0])
    .first()
  if (!changed) return error(404, 'No such agent')
  return token ? Response.json({ token }) : new Response(null, { status: 204 })
}

// An agent's webhook (migration 0029). Setting one makes its secret, answered once; a change of address keeps it, so the
// receiver's signature check goes on working. DELETE turns the webhook off and forgets the secret.
async function agentWebhook({ request, env, db, params }: Context) {
  let url: string | null = null
  if (request.method === 'PUT') {
    const parsed = parseWebhookUrl(await readJson(request), localDev(request, env))
    if (!parsed.ok) return error(400, parsed.error)
    url = parsed.value.url
  }
  const fresh = newWebhookSecret()
  const changed = await db
    .prepare(
      `UPDATE users SET webhook_url = ?1, webhook_secret = CASE WHEN ?1 IS NOT NULL THEN coalesce(webhook_secret, ?2) END
       WHERE id = ?3 AND is_agent = 1 RETURNING webhook_secret AS secret`,
    )
    .bind(url, fresh, params[0])
    .first<{ secret: string | null }>()
  if (!changed) return error(404, 'No such agent')
  return url ? Response.json({ webhookUrl: url, secret: changed.secret === fresh ? fresh : null }) : new Response(null, { status: 204 })
}

const agentColumns = `id, name, avatar_url AS avatarUrl, token_hash IS NOT NULL AS connected, webhook_url AS webhookUrl, created_at AS createdAt,
  last_call_at AS lastCallAt`
type AgentRow = { connected: number }
const toAgent = (row: AgentRow) => ({ ...row, connected: row.connected === 1 })

// An agent's picture, set by a person as the raw request body and stored as your own picture is (POST), or taken
// away (DELETE). The answer is the agent, as GET /api/agents lists it. An agent sets its own with /api/account/avatar.
async function agentAvatar({ request, env, db, user, params }: Context) {
  const id = params[0]!
  // Checked first, so an upload for no agent isn't stored.
  if (!(await db.prepare('SELECT 1 FROM users WHERE id = ? AND is_agent = 1').bind(id).first())) return error(404, 'No such agent')
  const stored = request.method === 'POST' ? await storeUpload(request, env, user.id) : null
  if (stored instanceof Response) return stored
  const agent = await db
    .prepare(
      `UPDATE users SET avatar_url = ? WHERE id = ? AND is_agent = 1
       RETURNING ${agentColumns}`,
    )
    .bind(stored, id)
    .first<AgentRow>()
  return Response.json(toAgent(agent!))
}

const tokenPath = /^\/api\/agents\/([^/]+)\/token$/
const webhookPath = /^\/api\/agents\/([^/]+)\/webhook$/
const avatarPath = /^\/api\/agents\/([^/]+)\/avatar$/

export const agentRoutes: Route[] = [
  [
    'GET',
    '/api/agents',
    async ({ db }) => {
      const { results } = await db.prepare(`SELECT ${agentColumns} FROM users WHERE is_agent = 1 ORDER BY name`).all<AgentRow>()
      return Response.json(results.map(toAgent))
    },
  ],

  [
    'POST',
    '/api/agents',
    async ({ request, db }) => {
      // The same rule as a person's own name.
      const parsed = parseAccountPatch({ name: ((await readJson(request)) as { name?: unknown } | undefined)?.name })
      if (!parsed.ok) return error(400, parsed.error)
      const id = crypto.randomUUID()
      const token = newToken()
      // An agent never signs in with a password, so its email only has to be unique: .invalid is reserved for that.
      const agent = await db
        .prepare(
          `INSERT INTO users (id, email, name, is_agent, token_hash) VALUES (?, ?, ?, 1, ?)
           RETURNING ${agentColumns}`,
        )
        .bind(id, `${id}@agents.invalid`, oneLine(parsed.value.name!), await hashToken(token))
        .first<AgentRow>()
      return Response.json({ agent: toAgent(agent!), token }, { status: 201 })
    },
  ],

  ['POST', tokenPath, agentToken],
  ['DELETE', tokenPath, agentToken],
  ['PUT', webhookPath, agentWebhook],
  ['DELETE', webhookPath, agentWebhook],
  ['POST', avatarPath, agentAvatar],
  ['DELETE', avatarPath, agentAvatar],
]
