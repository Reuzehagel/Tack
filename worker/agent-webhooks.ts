// An agent's webhook (migration 0029): Tack POSTs to it when the agent is assigned an issue, mentioned, or answered a
// question it asked (migration 0032), so a Claude Code routine or a GitHub Action can wake up and work the issue over MCP. The Inbox triggers queue the deliveries in
// webhook_deliveries; the Worker sends them after the request that recorded them, without making it wait.
import { toHex } from './bytes'
import type { Parsed, QuestionOption } from './issue-input'
import { maxUrl } from './limits'
import { issueUrl } from './links'
import { keyOf } from './sql'

const encoder = new TextEncoder()

export const isLocalHost = (host: string) => host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]'

// PUT /api/agents/:id/webhook: an https URL, or http on localhost when the dev server allows it (localDev).
export function parseWebhookUrl(body: unknown, localDev: boolean): Parsed<{ url: string }> {
  const raw = typeof body === 'object' && body !== null ? (body as { url?: unknown }).url : undefined
  const problem = 'The webhook URL must start with https://'
  if (typeof raw !== 'string' || !URL.canParse(raw)) return { ok: false, error: problem }
  if (raw.length > maxUrl) return { ok: false, error: `The webhook URL can be up to ${maxUrl} characters` }
  const url = new URL(raw)
  if (url.protocol !== 'https:' && !(localDev && url.protocol === 'http:' && isLocalHost(url.hostname))) return { ok: false, error: problem }
  // fetch sends neither, or refuses the address: a receiver checks Tack-Signature instead.
  if (url.username || url.password) return { ok: false, error: "The webhook URL can't hold a user name or password" }
  return { ok: true, value: { url: url.href } }
}

export const newWebhookSecret = () => `whsec_${toHex(crypto.getRandomValues(new Uint8Array(32)))}`

// "sha256=" and the hex HMAC-SHA256 of "<timestamp>.<body>": the timestamp is signed too, so a receiver that rejects
// old ones can't be replayed an old delivery.
export async function webhookSignature(secret: string, timestamp: string, body: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `sha256=${toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${body}`)))}`
}

type Reason = 'mention' | 'assigned' | 'answered'
const events: Record<Reason, string> = { mention: 'mentioned', assigned: 'assigned', answered: 'answered' }

type Delivery = {
  eventId: number
  kind: string
  body: string | null
  at: string
  byId: string | null
  byName: string | null
  key: string
  title: string
  agentId: string
  agentName: string
  url: string
  secret: string
  // An answered delivery's question, as JSON: its comment id, text and options, and the option picked (null for own words).
  question: string | null
}

// Sends every queued delivery once. Never throws: a receiver that is down or slow loses its delivery, not the change.
export async function deliverWebhooks(env: Env, origin: string) {
  try {
    const { results: queued } = await env.DB.prepare('DELETE FROM webhook_deliveries RETURNING user_id AS userId, event_id AS eventId, reason').all<{
      userId: string
      eventId: number
      reason: Reason
    }>()
    await Promise.all(
      queued.map(async ({ userId, eventId, reason }) => {
        const delivery = await env.DB.prepare(
          `SELECT e.id AS eventId, e.kind, e.body, e.created_at AS at, e.user_id AS byId, actor.name AS byName,
             ${keyOf('i')} AS key, i.title, agent.id AS agentId, agent.name AS agentName, agent.webhook_url AS url, agent.webhook_secret AS secret,
             CASE WHEN ? = 'answered' THEN (SELECT json_object('id', q.comment_id, 'body', asked.body, 'options', json(q.options), 'option', q.answer_option)
               FROM questions q JOIN issue_events asked ON asked.id = q.comment_id WHERE q.comment_id = e.parent_id) END AS question
           FROM issue_events e JOIN issues i ON i.number = e.issue_number JOIN users agent ON agent.id = ?
             LEFT JOIN users actor ON actor.id = e.user_id
           WHERE e.id = ? AND agent.webhook_url IS NOT NULL`,
        )
          .bind(reason, userId, eventId)
          .first<Delivery>()
        if (delivery) await send(delivery, reason, origin)
      }),
    )
  } catch (cause) {
    console.error('Webhook deliveries failed', cause)
  }
}

// The question's current answer: a delivery goes out right after the request that answered, before another can replace it.
const questionOf = (json: string) => {
  const { id, body, options, option } = JSON.parse(json) as {
    id: number
    body: string
    options: QuestionOption[]
    option: number | null
  }
  return { id, body, options, answer: { option, label: option === null ? null : options[option]!.label } }
}

async function send(delivery: Delivery, reason: Reason, origin: string) {
  const event = events[reason]
  const body = JSON.stringify({
    event,
    eventId: delivery.eventId,
    at: delivery.at,
    agent: { id: delivery.agentId, name: delivery.agentName },
    issue: { key: delivery.key, title: delivery.title, url: issueUrl(origin, delivery.key) },
    by: delivery.byId === null ? null : { id: delivery.byId, name: delivery.byName },
    comment:
      delivery.kind === 'comment' ? { id: delivery.eventId, body: delivery.body, url: issueUrl(origin, delivery.key, delivery.eventId) } : null,
    ...(delivery.question && { question: questionOf(delivery.question) }),
  })
  const timestamp = String(Math.floor(Date.now() / 1000))
  try {
    const response = await fetch(delivery.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Tack-Webhook',
        'tack-event': event,
        'tack-timestamp': timestamp,
        'tack-signature': await webhookSignature(delivery.secret, timestamp, body),
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
    await response.body?.cancel()
    if (!response.ok) console.error(`Webhook for ${delivery.agentName} answered ${response.status}`)
  } catch (cause) {
    console.error(`Webhook for ${delivery.agentName} failed`, cause)
  }
}
