// Questions (TCK-28, migration 0032) in SQL, for their routes (routes/questions.ts), the activity feed, the Inbox and
// accounts: a comment asking one person to pick an option or answer in their own words, plus its questions row.
import { mentionedIds } from './inbox'
import { isOpenQuestion, keyOf, now } from './sql'

// A question's state as JSON fields, from its questions row (alias q): who asked whom, the options, whether it blocks,
// the answer (null while open) with the option's label and who relayed it, if anyone, and whether and by whom it was
// withdrawn.
const stateFields = (q: string) =>
  `'askedBy', ${q}.asked_by, 'askedOf', ${q}.asked_of, 'options', json(${q}.options),
   'blocking', json(CASE ${q}.blocking WHEN 1 THEN 'true' ELSE 'false' END),
   'answer', json(CASE WHEN ${q}.answer_event_id IS NULL THEN NULL ELSE json_object('eventId', ${q}.answer_event_id, 'option', ${q}.answer_option,
     'label', json_extract(${q}.options, '$[' || ${q}.answer_option || '].label'), 'body', (SELECT body FROM issue_events WHERE id = ${q}.answer_event_id),
     'at', ${q}.answered_at, 'relayedBy', ${q}.relayed_by) END),
   'withdrawnAt', ${q}.withdrawn_at, 'withdrawnBy', ${q}.withdrawn_by`

// The question a comment asks, as JSON, or NULL: the activity feed's comments carry it (routes/activity.ts).
export const questionOf = (commentId: string) => `(SELECT json_object(${stateFields('q')}) FROM questions AS q WHERE q.comment_id = ${commentId})`

// The questions `where` and `order` pick (q, its issue i and its comment e in scope), as GET /api/questions lists them.
export async function listQuestions(db: D1Database, where: string, binds: unknown[], order: string) {
  const { results } = await db
    .prepare(
      `SELECT json_object('id', q.comment_id, 'issueNumber', q.issue_number, 'key', ${keyOf('i')}, 'title', i.title, 'body', e.body,
         'createdAt', e.created_at, ${stateFields('q')}) AS question
       FROM questions AS q JOIN issues AS i ON i.number = q.issue_number JOIN issue_events AS e ON e.id = q.comment_id
       WHERE ${where} ORDER BY ${order}`,
    )
    .bind(...binds)
    .all<{ question: string }>()
  return results.map((row) => JSON.parse(row.question) as unknown)
}

export const mentionsIn = async (db: D1Database, body: string, also: string[] = []) => {
  const { results } = await db.prepare('SELECT id, name FROM users').all<{ id: string; name: string }>()
  const ids = also.filter((id) => results.some((user) => user.id === id))
  return JSON.stringify([...new Set([...ids, ...mentionedIds(body, results)])])
}

// The questions this user asked that someone else withdrew, or that got a relayed answer, at or after since (on one
// issue, given one), oldest first: what MCP wait reports besides the Inbox, since a withdrawal records no event and a
// relayed answer is the asker's own reply, which tells nobody (another session of the same agent may be waiting).
// shortcut: at or after, so a change in the very millisecond the cursor was read comes twice rather than never.
export const closedSince = (db: D1Database, userId: string, since: string, issue: number | null) =>
  listQuestions(
    db,
    `q.asked_by = ? ${issue === null ? '' : 'AND q.issue_number = ?'}
       AND ((q.withdrawn_by IS NOT q.asked_by AND q.withdrawn_at >= ?) OR (q.relayed_by IS NOT NULL AND q.answered_at >= ?))`,
    [userId, issue, since, since].filter((value) => value !== null),
    'coalesce(q.withdrawn_at, q.answered_at)',
  )

// Deleting an account withdraws the open questions asked of it, by whoever deleted it.
export const withdrawAskedOf = (db: D1Database, id: string, by: string) =>
  db.prepare(`UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE asked_of = ? AND ${isOpenQuestion}`).bind(by, id)

// Takes an issue out of a person's Inbox, read, until something new happens on it: archiving it and answering a question
// on it do the same.
export const archiveIssue = (db: D1Database, userId: string, issue: number) =>
  db
    .prepare(
      `UPDATE notifications SET archived_at = coalesce(archived_at, ${now}), read_at = coalesce(read_at, ${now})
       WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)`,
    )
    .bind(userId, issue)
