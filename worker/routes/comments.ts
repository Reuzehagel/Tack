// Comments and replies on an issue: searching, writing, editing and deleting them, and reactions. Questions asked in
// a comment are questions.ts.
import { parseComment, parseNewComment, parseReaction } from '../issue-input'
import { mentionsIn } from '../questions'
import { now } from '../sql'
import { type EventRow, eventColumns, reactionsOf, toEvent } from './activity'
import { type Route, error, readJson } from './table'

// A question's comment keeps mentioning the person asked through an edit.
const askedOf = async (db: D1Database, id: number) =>
  (await db.prepare('SELECT asked_of AS id FROM questions WHERE comment_id = ?').bind(id).all<{ id: string }>()).results.map((row) => row.id)

const commentPath = /^\/api\/issues\/(\d+)\/comments\/(\d+)$/

export const commentRoutes: Route[] = [
  // The newest comments and replies holding ?q= anywhere in their Markdown, for ⌘K, which checks their words itself.
  // shortcut: lower() knows only ASCII and this scans every comment; move to an FTS5 table if search gets slow. Not LIKE,
  // whose pattern D1 limits to 50 bytes.
  [
    'GET',
    '/api/comments',
    async ({ request, db }) => {
      const query = new URL(request.url).searchParams.get('q')?.trim() ?? ''
      if (!query) return Response.json([])
      const { results } = await db
        .prepare(
          "SELECT issue_number AS issueNumber, body FROM issue_events WHERE kind = 'comment' AND instr(lower(body), lower(?)) > 0 ORDER BY id DESC LIMIT 50",
        )
        .bind(query)
        .all()
      return Response.json(results)
    },
  ],

  [
    'POST',
    /^\/api\/issues\/(\d+)\/comments$/,
    async ({ request, db, user, params }) => {
      const parsed = parseNewComment(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { body, parentId } = parsed.value
      // A reply's parent must be a comment on the same issue that isn't a reply itself.
      const created = await db
        .prepare(
          `INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, mentions)
           SELECT number, ?, 'comment', ?, ?, ? FROM issues WHERE number = ? AND (
             ? IS NULL OR EXISTS (
               SELECT 1 FROM issue_events AS parent
               WHERE parent.id = ? AND parent.issue_number = issues.number AND parent.kind = 'comment' AND parent.parent_id IS NULL
             )
           )
           RETURNING ${eventColumns}`,
        )
        .bind(user.id, body, parentId, await mentionsIn(db, body), Number(params[0]), parentId, parentId)
        .first<EventRow>()
      if (created) return Response.json(toEvent(created), { status: 201 })
      if (!parentId) return error(404, 'No such issue')
      const reply = await db
        .prepare("SELECT parent_id AS parentId FROM issue_events WHERE id = ? AND issue_number = ? AND kind = 'comment'")
        .bind(parentId, Number(params[0]))
        .first<{ parentId: number }>()
      return reply
        ? error(400, `Replies go one level deep: reply to comment ${reply.parentId}, which that one answers`)
        : error(404, 'No such comment to reply to')
    },
  ],

  // Only your own comments can be edited or deleted.
  [
    'PATCH',
    commentPath,
    async ({ request, db, user, params }) => {
      const parsed = parseComment(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const updated = await db
        .prepare(
          `UPDATE issue_events SET body = ?, mentions = ?, edited_at = ${now} WHERE id = ? AND issue_number = ? AND kind = 'comment' AND user_id = ?
           RETURNING ${eventColumns}`,
        )
        .bind(parsed.value, await mentionsIn(db, parsed.value, await askedOf(db, Number(params[1]))), Number(params[1]), Number(params[0]), user.id)
        .first<EventRow>()
      return updated ? Response.json(toEvent(updated)) : error(404, 'No such comment of yours')
    },
  ],

  [
    'DELETE',
    commentPath,
    async ({ db, user, params }) => {
      const id = Number(params[1])
      const yours = "id = ? AND issue_number = ? AND kind = 'comment' AND user_id = ?"
      // Deleting a comment deletes its replies with it, then every reaction left without its comment.
      const [, deleted] = await db.batch([
        db
          .prepare(`DELETE FROM issue_events WHERE parent_id = ? AND EXISTS (SELECT 1 FROM issue_events WHERE ${yours})`)
          .bind(id, id, Number(params[0]), user.id),
        db.prepare(`DELETE FROM issue_events WHERE ${yours} RETURNING id`).bind(id, Number(params[0]), user.id),
        db.prepare('DELETE FROM comment_reactions WHERE event_id NOT IN (SELECT id FROM issue_events)'),
      ])
      return deleted!.results.length > 0 ? new Response(null, { status: 204 }) : error(404, 'No such comment of yours')
    },
  ],

  // Toggles your reaction on anyone's comment, and answers with the comment's reactions.
  [
    'POST',
    /^\/api\/issues\/(\d+)\/comments\/(\d+)\/reactions$/,
    async ({ request, db, user, params }) => {
      const parsed = parseReaction(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const id = Number(params[1])
      const exists = await db
        .prepare("SELECT 1 FROM issue_events WHERE id = ? AND issue_number = ? AND kind = 'comment'")
        .bind(id, Number(params[0]))
        .first()
      if (!exists) return error(404, 'No such comment')
      await db.batch([
        db.prepare('DELETE FROM comment_reactions WHERE event_id = ? AND user_id = ? AND emoji = ? RETURNING emoji').bind(id, user.id, parsed.value),
        db.prepare('INSERT INTO comment_reactions (event_id, user_id, emoji) SELECT ?, ?, ? WHERE changes() = 0').bind(id, user.id, parsed.value),
      ])
      const row = await db
        .prepare(`SELECT ${reactionsOf('?')} AS reactions`)
        .bind(id)
        .first<{ reactions: string }>()
      return Response.json(JSON.parse(row!.reactions))
    },
  ],
]
