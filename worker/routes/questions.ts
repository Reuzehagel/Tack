// Questions: asking one writes the comment and its questions row in one batch; an answer is a reply comment by the
// person asked, or by the asker relaying it.
import { type QuestionOption, parseAnswer, parseNewQuestion } from '../issue-input'
import { archiveIssue, listQuestions, mentionsIn } from '../questions'
import { refuseWhen, retryRefused } from '../refuse'
import { isOpenQuestion, now } from '../sql'
import { type Context, type Route, error, readJson } from './table'

const getQuestion = async (db: D1Database, id: number) => (await listQuestions(db, 'q.comment_id = ?', [id], 'q.comment_id'))[0]

type Row = { askedBy: string; askedOf: string; options: string; answered: number; withdrawn: number }
const rowOf = (db: D1Database, issue: number, id: number) =>
  db
    .prepare(
      `SELECT asked_by AS askedBy, asked_of AS askedOf, options, answer_event_id IS NOT NULL AS answered, withdrawn_at IS NOT NULL AS withdrawn
       FROM questions WHERE comment_id = ? AND issue_number = ?`,
    )
    .bind(id, issue)
    .first<Row>()

// /relay (TCK-102): the asker records the answer the person gave it elsewhere, in a chat, while the question is open.
// The reply is the asker's and the row says who relayed it, so it never reads as the person's click; everything an
// answer moves (the Inbox, Waiting on, the merge gate, the answered webhook) moves the same.
async function answer({ request, db, user, params }: Context) {
  const [issue, id, relay] = [Number(params[0]), Number(params[1]), params[2] === 'relay']
  const input = await readJson(request)
  return retryRefused(async () => {
    const question = await rowOf(db, issue, id)
    if (!question) return error(404, 'No such question')
    if (relay ? question.askedBy !== user.id : question.askedOf !== user.id)
      return error(403, relay ? 'Only the asker can record an answer given elsewhere' : 'Only the person asked can answer')
    if (question.withdrawn) return error(409, 'This question was withdrawn')
    if (relay && question.answered) return error(409, 'This question is answered')
    const options = JSON.parse(question.options) as QuestionOption[]
    const parsed = parseAnswer(input, options.length)
    if (!parsed.ok) return error(400, parsed.error)
    const option = 'option' in parsed.value ? parsed.value.option : null
    const body = 'body' in parsed.value ? parsed.value.body : options[parsed.value.option]!.label
    // The answer is a reply to the question; answering again points the question at the new one.
    await db.batch([
      refuseWhen(db, `NOT EXISTS (SELECT 1 FROM questions WHERE comment_id = ? AND ${relay ? isOpenQuestion : 'withdrawn_at IS NULL'})`, id),
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, mentions) VALUES (?, ?, 'comment', ?, ?, ?)")
        .bind(issue, user.id, body, id, await mentionsIn(db, body)),
      db
        .prepare(
          `UPDATE questions SET answer_event_id = last_insert_rowid(), answer_option = ?, answered_at = ${now}, relayed_by = ? WHERE comment_id = ?`,
        )
        .bind(option, relay ? user.id : null, id),
      archiveIssue(db, question.askedOf, issue),
    ])
    return Response.json(await getQuestion(db, id))
  })
}

export const questionRoutes: Route[] = [
  // Open questions by default, newest first; ?all for answered and withdrawn ones too, ?issue=<number>, ?askedOf=me
  // and ?askedBy=me to narrow them.
  [
    'GET',
    '/api/questions',
    async ({ request, db, user }) => {
      const params = new URL(request.url).searchParams
      const filters = Object.entries({
        'q.issue_number = ?': params.has('issue') ? Number(params.get('issue')) : undefined,
        'q.asked_of = ?': params.get('askedOf') === 'me' ? user.id : undefined,
        'q.asked_by = ?': params.get('askedBy') === 'me' ? user.id : undefined,
      }).filter(([, value]) => value !== undefined)
      const where = [params.has('all') ? 'true' : isOpenQuestion, ...filters.map(([sql]) => sql)]
      return Response.json(
        await listQuestions(
          db,
          where.join(' AND '),
          filters.map(([, value]) => value),
          'q.comment_id DESC',
        ),
      )
    },
  ],

  [
    'POST',
    /^\/api\/issues\/(\d+)\/questions$/,
    async ({ request, db, user, params }) => {
      const parsed = parseNewQuestion(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const { body, options, askedOf, blocking } = parsed.value
      const issue = Number(params[0])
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
    },
  ],

  ['POST', /^\/api\/issues\/(\d+)\/questions\/(\d+)\/(answer|relay)$/, answer],

  // Withdrawing: the asker or the person asked. A withdrawn question stays in the feed, marked, and stops blocking.
  [
    'DELETE',
    /^\/api\/issues\/(\d+)\/questions\/(\d+)$/,
    async ({ db, user, params }) => {
      const id = Number(params[1])
      const question = await rowOf(db, Number(params[0]), id)
      if (!question) return error(404, 'No such question')
      if (user.id !== question.askedBy && user.id !== question.askedOf) return error(403, 'Only the asker or the person asked can withdraw it')
      if (question.answered) return error(409, 'This question is answered')
      await db
        .prepare(`UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE comment_id = ? AND ${isOpenQuestion}`)
        .bind(user.id, id)
        .run()
      // An answer that came in since the check above keeps the question answered.
      if ((await rowOf(db, Number(params[0]), id))?.answered) return error(409, 'This question is answered')
      return Response.json(await getQuestion(db, id))
    },
  ],
]
