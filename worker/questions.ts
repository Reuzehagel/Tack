// Questions (TCK-28, migration 0032): a comment asking one person to pick an option or answer in their own words. Asking
// writes the comment and its questions row in one batch; an answer is a reply comment by the person asked.
import { mentionedIds } from './inbox'
import { type QuestionOption, parseAnswer, parseNewQuestion } from './issue-input'
import { keyOf, now } from './sql'

type User = { id: string }

const error = (status: number, message: string) => Response.json({ error: message }, { status })
const readJson = (request: Request) => request.json().catch(() => undefined)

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

const selectQuestions = `SELECT json_object('id', q.comment_id, 'issueNumber', q.issue_number, 'key', ${keyOf('i')}, 'title', i.title, 'body', e.body,
    'createdAt', e.created_at, ${stateFields('q')}) AS question
  FROM questions AS q JOIN issues AS i ON i.number = q.issue_number JOIN issue_events AS e ON e.id = q.comment_id`
const isOpen = 'q.answer_event_id IS NULL AND q.withdrawn_at IS NULL'

const getQuestion = async (db: D1Database, id: number) => {
  const row = await db.prepare(`${selectQuestions} WHERE q.comment_id = ?`).bind(id).first<{ question: string }>()
  return row && (JSON.parse(row.question) as unknown)
}

export const mentionsIn = async (db: D1Database, body: string, also: string[] = []) => {
  const { results } = await db.prepare('SELECT id, name FROM users').all<{ id: string; name: string }>()
  const ids = also.filter((id) => results.some((user) => user.id === id))
  return JSON.stringify([...new Set([...ids, ...mentionedIds(body, results)])])
}

type Row = { askedBy: string; askedOf: string; options: string; answered: number; withdrawn: number }
const rowOf = (db: D1Database, issue: number, id: number) =>
  db
    .prepare(
      `SELECT asked_by AS askedBy, asked_of AS askedOf, options, answer_event_id IS NOT NULL AS answered, withdrawn_at IS NOT NULL AS withdrawn
       FROM questions WHERE comment_id = ? AND issue_number = ?`,
    )
    .bind(id, issue)
    .first<Row>()

export async function questionRoutes(request: Request, db: D1Database, path: string, user: User): Promise<Response | null> {
  // Open questions by default, newest first; ?all for answered and withdrawn ones too, ?issue=<number>, ?askedOf=me
  // and ?askedBy=me to narrow them.
  if (path === '/api/questions' && request.method === 'GET') {
    const params = new URL(request.url).searchParams
    const filters = Object.entries({
      'q.issue_number = ?': params.has('issue') ? Number(params.get('issue')) : undefined,
      'q.asked_of = ?': params.get('askedOf') === 'me' ? user.id : undefined,
      'q.asked_by = ?': params.get('askedBy') === 'me' ? user.id : undefined,
    }).filter(([, value]) => value !== undefined)
    const where = [...(params.has('all') ? [] : [isOpen]), ...filters.map(([sql]) => sql)]
    const binds = filters.map(([, value]) => value)
    const { results } = await db
      .prepare(`${selectQuestions} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY q.comment_id DESC`)
      .bind(...binds)
      .all<{ question: string }>()
    return Response.json(results.map((row) => JSON.parse(row.question) as unknown))
  }

  const asking = path.match(/^\/api\/issues\/(\d+)\/questions$/)
  if (asking && request.method === 'POST') {
    const parsed = parseNewQuestion(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { body, options, askedOf, blocking } = parsed.value
    const issue = Number(asking[1])
    if (!(await db.prepare('SELECT 1 FROM issues WHERE number = ?').bind(issue).first())) return error(404, 'No such issue')
    // Only people are asked, so no agent can approve what another agent proposes.
    const asked = await db.prepare('SELECT is_agent AS isAgent FROM users WHERE id = ?').bind(askedOf).first<{ isAgent: number }>()
    if (!asked) return error(400, 'askedOf is not a person')
    if (asked.isAgent) return error(400, 'Only people can be asked, not agents')
    // The comment mentions the person asked, so the Inbox triggers tell them.
    const [, inserted] = await db.batch<{ id: number }>([
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, mentions) VALUES (?, ?, 'comment', ?, ?)")
        .bind(issue, user.id, body, await mentionsIn(db, body, [askedOf])),
      db
        .prepare(
          'INSERT INTO questions (comment_id, issue_number, asked_by, asked_of, options, blocking) VALUES (last_insert_rowid(), ?, ?, ?, ?, ?) RETURNING comment_id AS id',
        )
        .bind(issue, user.id, askedOf, JSON.stringify(options), blocking ? 1 : 0),
    ])
    return Response.json(await getQuestion(db, inserted!.results[0]!.id), { status: 201 })
  }

  // /relay (TCK-102): the asker records the answer the person gave it elsewhere, in a chat, while the question is open.
  // The reply is the asker's and the row says who relayed it, so it never reads as the person's click; everything an
  // answer moves (the Inbox, Waiting on, the merge gate, the answered webhook) moves the same.
  const answering = path.match(/^\/api\/issues\/(\d+)\/questions\/(\d+)\/(answer|relay)$/)
  if (answering && request.method === 'POST') {
    const id = Number(answering[2])
    const relay = answering[3] === 'relay'
    const question = await rowOf(db, Number(answering[1]), id)
    if (!question) return error(404, 'No such question')
    if (relay ? question.askedBy !== user.id : question.askedOf !== user.id)
      return error(403, relay ? 'Only the asker can record an answer given elsewhere' : 'Only the person asked can answer')
    if (question.withdrawn) return error(409, 'This question was withdrawn')
    if (relay && question.answered) return error(409, 'This question is answered')
    const options = JSON.parse(question.options) as QuestionOption[]
    const parsed = parseAnswer(await readJson(request), options.length)
    if (!parsed.ok) return error(400, parsed.error)
    const option = 'option' in parsed.value ? parsed.value.option : null
    const body = option === null ? (parsed.value as { body: string }).body : options[option]!.label
    // The answer is a reply to the question; answering again points the question at the new one. It also archives
    // the person asked's notifications on the issue, as PUT /api/inbox/archived/:number does.
    await db.batch([
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, mentions) VALUES (?, ?, 'comment', ?, ?, ?)")
        .bind(Number(answering[1]), user.id, body, id, await mentionsIn(db, body)),
      db
        .prepare(
          `UPDATE questions SET answer_event_id = last_insert_rowid(), answer_option = ?, answered_at = ${now}, relayed_by = ? WHERE comment_id = ?`,
        )
        .bind(option, relay ? user.id : null, id),
      db
        .prepare(
          `UPDATE notifications SET archived_at = coalesce(archived_at, ${now}), read_at = coalesce(read_at, ${now})
           WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)`,
        )
        .bind(question.askedOf, Number(answering[1])),
    ])
    return Response.json(await getQuestion(db, id))
  }

  // Withdrawing: the asker or the person asked. A withdrawn question stays in the feed, marked, and stops blocking.
  const withdrawing = path.match(/^\/api\/issues\/(\d+)\/questions\/(\d+)$/)
  if (withdrawing && request.method === 'DELETE') {
    const id = Number(withdrawing[2])
    const question = await rowOf(db, Number(withdrawing[1]), id)
    if (!question) return error(404, 'No such question')
    if (user.id !== question.askedBy && user.id !== question.askedOf) return error(403, 'Only the asker or the person asked can withdraw it')
    if (question.answered) return error(409, 'This question is answered')
    await db
      .prepare(`UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE comment_id = ? AND withdrawn_at IS NULL`)
      .bind(user.id, id)
      .run()
    return Response.json(await getQuestion(db, id))
  }

  return null
}

// The questions this user asked that someone else withdrew, or that got a relayed answer, at or after since (on one
// issue, given one), oldest first: what MCP wait reports besides the Inbox, since a withdrawal records no event and a
// relayed answer is the asker's own reply, which tells nobody (another session of the same agent may be waiting).
// shortcut: at or after, so a change in the very millisecond the cursor was read comes twice rather than never.
export const closedSince = async (db: D1Database, userId: string, since: string, issue: number | null) => {
  const { results } = await db
    .prepare(
      `${selectQuestions} WHERE q.asked_by = ? ${issue === null ? '' : 'AND q.issue_number = ?'}
         AND ((q.withdrawn_by IS NOT q.asked_by AND q.withdrawn_at >= ?) OR (q.relayed_by IS NOT NULL AND q.answered_at >= ?))
       ORDER BY coalesce(q.withdrawn_at, q.answered_at)`,
    )
    .bind(...[userId, issue, since, since].filter((value) => value !== null))
    .all<{ question: string }>()
  return results.map((row) => JSON.parse(row.question) as unknown)
}

// Deleting an account withdraws the open questions asked of it, by whoever deleted it.
export const withdrawAskedOf = (db: D1Database, id: string, by: string) =>
  db
    .prepare(`UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE asked_of = ? AND answer_event_id IS NULL AND withdrawn_at IS NULL`)
    .bind(by, id)
