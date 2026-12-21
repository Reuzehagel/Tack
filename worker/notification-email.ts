// Email for a question asked of you, a mention and an issue assigned to you (migration 0042). The Inbox triggers queue
// them in email_deliveries; the Worker sends them after the request that recorded them, without making it wait.
import { canEmail, sendEmail } from './email'
import type { QuestionOption } from './issue-input'
import { issueUrl } from './links'
import { keyOf } from './sql'

export const emailKinds = ['question', 'mention', 'assigned'] as const
export type EmailKind = (typeof emailKinds)[number]
export type EmailSettings = Record<EmailKind, boolean>

// Each is off until the person turns it on, and sends only while Tack can send email.
export const emailSettingsOf = (json: string | null): EmailSettings => ({
  question: false,
  mention: false,
  assigned: false,
  ...(json ? (JSON.parse(json) as Partial<EmailSettings>) : {}),
})

// PUT /api/account/email: any of the three, each true or false.
export function parseEmailSettings(body: unknown): Partial<EmailSettings> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
  const entries = Object.entries(body).filter(([kind]) => (emailKinds as readonly string[]).includes(kind))
  if (entries.length === 0 || entries.some(([, on]) => typeof on !== 'boolean')) return null
  return Object.fromEntries(entries)
}

type Delivery = {
  eventId: number
  kind: string
  body: string | null
  byName: string | null
  key: string
  title: string
  to: string
  settings: string | null
  // The question this comment asks of them, as JSON options, or null.
  options: string | null
}

// Sends every queued email once. With no provider the queue is just emptied. Never throws: a refused email is logged,
// and the change it tells of already happened.
export async function deliverEmails(env: Env, origin: string) {
  try {
    const { results: queued } = await env.DB.prepare('DELETE FROM email_deliveries RETURNING user_id AS userId, event_id AS eventId, reason').all<{
      userId: string
      eventId: number
      reason: 'mention' | 'assigned'
    }>()
    if (queued.length === 0 || !canEmail(env)) return
    await Promise.all(
      queued.map(async ({ userId, eventId, reason }) => {
        const delivery = await env.DB.prepare(
          `SELECT e.id AS eventId, e.kind, e.body, actor.name AS byName, ${keyOf('i')} AS key, i.title, u.email AS "to", u.email_settings AS settings,
             (SELECT q.options FROM questions q WHERE q.comment_id = e.id AND q.asked_of = u.id) AS options
           FROM issue_events e JOIN issues i ON i.number = e.issue_number JOIN users u ON u.id = ?
             LEFT JOIN users actor ON actor.id = e.user_id
           WHERE e.id = ? AND u.is_agent = 0`,
        )
          .bind(userId, eventId)
          .first<Delivery>()
        if (!delivery) return
        const kind: EmailKind = reason === 'assigned' ? 'assigned' : delivery.options ? 'question' : 'mention'
        if (!emailSettingsOf(delivery.settings)[kind]) return
        try {
          await sendEmail(env, { to: delivery.to, ...message(delivery, kind, origin) })
        } catch (cause) {
          console.error(`Email to ${userId} failed`, cause)
        }
      }),
    )
  } catch (cause) {
    console.error('Email deliveries failed', cause)
  }
}

function message(delivery: Delivery, kind: EmailKind, origin: string) {
  const issue = `${delivery.key} ${delivery.title}`
  const by = delivery.byName ?? 'Someone'
  const link = issueUrl(origin, delivery.key, delivery.kind === 'comment' ? delivery.eventId : undefined)
  const options = delivery.options ? (JSON.parse(delivery.options) as QuestionOption[]) : []
  const [subject, lead, action] = {
    question: [`${by} asked you a question on ${delivery.key}`, `${by} asked you a question on ${issue}:`, 'Answer it in Tack'],
    mention: [`${by} mentioned you on ${delivery.key}`, `${by} mentioned you on ${issue}:`, 'Reply in Tack'],
    assigned: [`${by} assigned you ${delivery.key}`, `${by} assigned you ${issue}.`, 'Open it in Tack'],
  }[kind]
  const text = [
    lead,
    ...(kind === 'assigned' ? [] : ['', delivery.body ?? '']),
    ...(options.length ? ['', ...options.map((option, index) => `${index + 1}. ${option.label}: ${option.reason}`)] : []),
    '',
    `${action}: ${link}`,
    '',
    `Switch these emails off: ${origin}/inbox?preferences=notifications`,
  ].join('\n')
  // The title is anyone's text: no line break reaches the subject header.
  return { subject: `${subject}: ${delivery.title}`.replace(/\s+/g, ' '), text: `${text}\n` }
}
