// An agent's webhook (migration 0029): Tack POSTs to it when the agent is assigned an issue or mentioned, so a Claude
// Code routine or a GitHub Action can wake up and work the issue over MCP. The Inbox triggers queue the deliveries in
// webhook_deliveries; the Worker sends them after the request that recorded them, without making it wait.
import type { Parsed } from './issue-input'
import { keyOf } from './sql'

const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')

export const isLocalHost = (host: string) => host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]'

// PUT /api/agents/:id/webhook: an https URL, or http on localhost when the dev server allows it (localDev).
export function parseWebhookUrl(body: unknown, localDev: boolean): Parsed<{ url: string }> {
  const raw = typeof body === 'object' && body !== null ? (body as { url?: unknown }).url : undefined
  const problem = 'The webhook URL must start with https://'
  if (typeof raw !== 'string' || raw.length > 2000 || !URL.canParse(raw)) return { ok: false, error: problem }
  const url = new URL(raw)
  if (url.protocol !== 'https:' && !(localDev && url.protocol === 'http:' && isLocalHost(url.hostname))) return { ok: false, error: problem }
  return { ok: true, value: { url: url.href } }
}

export const newWebhookSecret = () => `whsec_${hex(crypto.getRandomValues(new Uint8Array(32)).buffer)}`

// "sha256=" and the hex HMAC-SHA256 of "<timestamp>.<body>": the timestamp is signed too, so a receiver that rejects
// old ones can't be replayed an old delivery.
export async function webhookSignature(secret: string, timestamp: string, body: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `sha256=${hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${body}`)))}`
}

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
}

// Sends every queued delivery once. Never throws: a receiver that is down or slow loses its delivery, not the change.
export async function deliverWebhooks(env: Env, origin: string) {
  try {
    const { results: queued } = await env.DB.prepare('DELETE FROM webhook_deliveries RETURNING user_id AS userId, event_id AS eventId, reason').all<{
      userId: string
      eventId: number
      reason: 'mention' | 'assigned'
    }>()
    await Promise.all(
      queued.map(async ({ userId, eventId, reason }) => {
        const delivery = await env.DB.prepare(
          `SELECT e.id AS eventId, e.kind, e.body, e.created_at AS at, e.user_id AS byId, actor.name AS byName,
             ${keyOf('i')} AS key, i.title, agent.id AS agentId, agent.name AS agentName, agent.webhook_url AS url, agent.webhook_secret AS secret
           FROM issue_events e JOIN issues i ON i.number = e.issue_number JOIN users agent ON agent.id = ?
             LEFT JOIN users actor ON actor.id = e.user_id
           WHERE e.id = ? AND agent.webhook_url IS NOT NULL`,
        )
          .bind(userId, eventId)
          .first<Delivery>()
        if (delivery) await send(delivery, reason, origin)
      }),
    )
  } catch (cause) {
    console.error('Webhook deliveries failed', cause)
  }
}

async function send(delivery: Delivery, reason: 'mention' | 'assigned', origin: string) {
  const issueUrl = `${origin}/issues/${delivery.key.toLowerCase()}`
  const event = reason === 'mention' ? 'mentioned' : 'assigned'
  const body = JSON.stringify({
    event,
    eventId: delivery.eventId,
    at: delivery.at,
    agent: { id: delivery.agentId, name: delivery.agentName },
    issue: { key: delivery.key, title: delivery.title, url: issueUrl },
    by: delivery.byId === null ? null : { id: delivery.byId, name: delivery.byName },
    comment: delivery.kind === 'comment' ? { id: delivery.eventId, body: delivery.body, url: `${issueUrl}#comment-${delivery.eventId}` } : null,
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
