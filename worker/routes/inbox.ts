// The Inbox: your notifications (filled by the triggers in docs/data.md), what MCP wait waits for, and marking them
// read or archived.
import { parseInboxUpdate } from '../inbox'
import { parseIssuePatch } from '../issue-input'
import { closedSince } from '../questions'
import { keyOf, now } from '../sql'
import { type EventRow, eventColumns, toEvent } from './activity'
import { type Context, type Route, error, readJson } from './table'

// Your notifications, each with its event and the issue it's on: the Inbox, and what MCP wait reports. where and binds
// narrow them past the user's own; order is ORDER BY's direction on the notification id, with any LIMIT.
const inboxItems = async (db: D1Database, userId: string, where: string, binds: unknown[], order: string) => {
  const { results } = await db
    .prepare(
      `SELECT notifications.id AS notificationId, reason, read_at AS readAt, archived_at AS archivedAt, ${keyOf('issues')} AS issueKey, issues.title AS issueTitle,
         issues.status AS issueStatus, event.*
       FROM notifications
       JOIN (SELECT issue_number AS issueNumber, ${eventColumns} FROM issue_events) AS event ON event.id = notifications.event_id
       JOIN issues ON issues.number = event.issueNumber
       WHERE notifications.user_id = ? ${where} ORDER BY notifications.id ${order}`,
    )
    .bind(userId, ...binds)
    .all<
      EventRow & {
        notificationId: number
        reason: string
        readAt: string | null
        archivedAt: string | null
        issueNumber: number
        issueKey: string
        issueTitle: string
        issueStatus: string
      }
    >()
  return results.map(({ notificationId, reason, readAt, archivedAt, issueNumber, issueKey, issueTitle, issueStatus, ...event }) => ({
    id: notificationId,
    reason,
    readAt,
    archivedAt,
    issue: { number: issueNumber, key: issueKey, title: issueTitle, status: issueStatus },
    event: toEvent(event),
  }))
}

// Archives everything you were told about an issue (PUT), marking it read, or brings it back to the Inbox (DELETE).
async function archive({ request, db, user, params }: Context) {
  await db
    .prepare(
      request.method === 'PUT'
        ? `UPDATE notifications SET archived_at = coalesce(archived_at, ${now}), read_at = coalesce(read_at, ${now})
           WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)`
        : 'UPDATE notifications SET archived_at = NULL WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)',
    )
    .bind(user.id, Number(params[0]))
    .run()
  return new Response(null, { status: 204 })
}

const archivedPath = /^\/api\/inbox\/archived\/(\d+)$/

export const inboxRoutes: Route[] = [
  // Your notifications, newest first, each with its event and the issue it's on. The client groups them by issue.
  [
    'GET',
    '/api/inbox',
    async ({ request, db, user }) => {
      // ?today= is the browser's own day: Tack stores no time zone, so only the caller knows which day it is for them.
      // Each open issue assigned to you that is due by then records, once per due date, that it reached it; the
      // notify_event trigger puts that in your Inbox. Asking again records nothing new.
      const day = new URL(request.url).searchParams.get('today')
      if (day !== null) {
        // The same days a due date can be.
        if (!parseIssuePatch({ dueDate: day }).ok) return error(400, 'today must be a date like 2026-12-31')
        await db
          .prepare(
            `INSERT INTO issue_events (issue_number, kind, to_value)
             SELECT number, 'due', due_date FROM issues
             WHERE assignee_id = ? AND due_date <= ? AND status NOT IN ('done', 'canceled')
               AND NOT EXISTS (SELECT 1 FROM issue_events WHERE issue_number = issues.number AND kind = 'due' AND to_value = issues.due_date)`,
          )
          .bind(user.id, day)
          .run()
      }
      return Response.json(await inboxItems(db, user.id, '', [], 'DESC LIMIT 300'))
    },
  ],

  // What reached your Inbox after a cursor, oldest first, and the questions you asked that someone else withdrew, or that
  // got a relayed answer, since: what the MCP tool wait (TCK-37) waits for. The cursor is "<notification id>~<time>";
  // without one, everything after your latest own event, so what came since you last acted. ?issue=<number> narrows
  // both to one issue.
  [
    'GET',
    '/api/inbox/new',
    async ({ request, db, user }) => {
      const params = new URL(request.url).searchParams
      const issue = params.has('issue') ? Number(params.get('issue')) : null
      const cursor = /^(\d+)~(.+)$/.exec(params.get('after') ?? '')
      if (issue !== null && !Number.isInteger(issue)) return error(400, 'issue must be an issue number')
      if (params.has('after') && !cursor) return error(400, 'Not a cursor that wait answered')
      const onIssue = issue === null ? '' : 'AND issue_number = ?'
      // Read before the rest, so whatever lands meanwhile comes now or next time, never neither.
      const clock = (await db
        .prepare(`SELECT ${now} AS now, coalesce((SELECT max(id) FROM notifications WHERE user_id = ?), 0) AS latest`)
        .bind(user.id)
        .first<{ now: string; latest: number }>())!
      const own = cursor
        ? null
        : await db
            .prepare(`SELECT id, created_at AS at FROM issue_events WHERE user_id = ? ${onIssue} ORDER BY id DESC LIMIT 1`)
            .bind(...[user.id, issue].filter((value) => value !== null))
            .first<{ id: number; at: string }>()
      const items = await inboxItems(
        db,
        user.id,
        `AND ${cursor ? 'notifications.id' : 'notifications.event_id'} > ? ${issue === null ? '' : 'AND event.issueNumber = ?'}`,
        [cursor ? Number(cursor[1]) : (own?.id ?? 0), ...(issue === null ? [] : [issue])],
        'ASC LIMIT 50',
      )
      const closed = await closedSince(db, user.id, cursor ? cursor[2]! : (own?.at ?? ''), issue)
      const last = items.at(-1)?.id ?? (cursor ? Number(cursor[1]) : clock.latest)
      return Response.json({ items, closed, cursor: `${last}~${clock.now}` })
    },
  ],

  // Marks everything you were told about these issues read, or unread.
  [
    'PATCH',
    '/api/inbox',
    async ({ request, db, user }) => {
      const parsed = parseInboxUpdate(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      await db
        .prepare(
          `UPDATE notifications SET read_at = CASE WHEN ? THEN coalesce(read_at, ${now}) END
           WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number IN (SELECT value FROM json_each(?)))`,
        )
        .bind(parsed.value.read ? 1 : 0, user.id, JSON.stringify(parsed.value.issues))
        .run()
      return new Response(null, { status: 204 })
    },
  ],

  ['PUT', archivedPath, archive],
  ['DELETE', archivedPath, archive],
]
