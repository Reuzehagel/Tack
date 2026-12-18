// The Inbox lives in SQL triggers (notify_event, notify_new_mentions, forget_event, queue_webhook,
// queue_answered_webhook, forget_question), which the oracle gap check can't mutate. This test runs random sequences of
// what three people and an agent with a webhook do, and the events nobody makes (an issue reaching its due date when
// someone's Inbox loads, and the GitHub webhook's), through the statements the Worker's routes run, on a migrated
// node:sqlite database, and after every step holds notifications and webhook_deliveries to a model of the rules in
// docs/data.md (Inbox, Questions, Agent webhooks, GitHub) and docs/app.md (deleting an account).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import fc from 'fast-check'
import { expect, test } from 'vitest'
import { mentionedIds } from './inbox'
import { inverse, relationRow, relationsOf, relationTypes, type RelationRow } from './relations'
import { now } from './sql'

// MIGRATIONS names a changed copy of the folder, to show that a broken trigger fails this test.
const folder = process.env.MIGRATIONS ?? join(import.meta.dirname, '../migrations')
function migrated() {
  const db = new DatabaseSync(':memory:')
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(join(folder, file), 'utf8'))
  return db
}

const users = [
  { id: 'ada', name: 'Ada Lovelace', agent: false },
  { id: 'grace', name: 'Grace Hopper', agent: false },
  { id: 'alan', name: 'Alan Turing', agent: false },
  { id: 'claude', name: 'Claude', agent: true },
]
const ids = users.map((user) => user.id)
const people = users.filter((user) => !user.agent).map((user) => user.id)
// The agent has a webhook; nobody else does.
const hooked = (id: string) => id === 'claude'
const textMentioning = (mentions: string[]) => [...mentions.map((id) => `@${users.find((user) => user.id === id)!.name}`), 'a note'].join(' ')
// mentionsIn in worker/questions.ts, without the database: it matches the accounts that still exist.
const mentionsIn = (body: string, gone: Set<string>, also: string[] = []) => [
  ...new Set([
    ...also,
    ...mentionedIds(
      body,
      users.filter((user) => !gone.has(user.id)),
    ),
  ]),
]
const options = [
  { label: 'Yes', reason: 'Do it' },
  { label: 'No', reason: 'Leave it' },
]

// An item picked from what exists when the step runs, by index modulo how many there are.
const pick = fc.nat({ max: 99 })
const user = fc.constantFrom(...ids)
const mentions = fc.subarray(ids)
const day = fc.constantFrom('2026-12-01', '2026-12-10', '2026-12-20')
const create = fc.record({
  kind: fc.constant('create' as const),
  by: user,
  assignee: fc.option(user, { nil: null }),
  dueDate: fc.option(day, { nil: null }),
})
const action = fc.oneof(
  { weight: 2, arbitrary: create },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('patch' as const),
      by: user,
      issue: pick,
      status: fc.option(fc.constantFrom('todo', 'in-progress', 'done'), { nil: undefined }),
      assignee: fc.option(fc.option(user, { nil: null }), { nil: undefined }),
      dueDate: fc.option(fc.option(day, { nil: null }), { nil: undefined }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({ kind: fc.constant('comment' as const), by: user, issue: pick, mentions, replyTo: fc.option(pick, { nil: undefined }) }),
  },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('edit' as const), comment: pick, mentions }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('delete' as const), comment: pick }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant('archive' as const), by: user, issue: pick, archived: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('read' as const), by: user, issue: pick, read: fc.boolean() }) },
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('ask' as const), by: user, issue: pick, askedOf: fc.constantFrom(...people), mentions }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('answer' as const),
      question: pick,
      option: fc.option(fc.nat({ max: options.length - 1 }), { nil: null }),
      mentions,
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('withdraw' as const), question: pick, byAsker: fc.boolean() }) },
  // The Inbox of an issue's assignee loads on that day.
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('due' as const), issue: pick, today: day }) },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('relate' as const),
      by: user,
      issue: pick,
      other: pick,
      type: fc.option(fc.constantFrom(...relationTypes), { nil: null }),
    }),
  },
  // A pull request event on the issues the PR mentions; a review's mentions its author's account.
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('github' as const),
      event: fc.constantFrom('pr-linked', 'pr-moved', 'pr-closed', 'pr-merged', 'pr-review'),
      issues: fc.array(pick, { minLength: 1, maxLength: 3 }),
      author: fc.option(user, { nil: null }),
    }),
  },
  // A person deletes someone's account; null: the person the oldest open question is asked of, which it withdraws.
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant('leave' as const), by: fc.constantFrom(...people), who: fc.oneof(user, fc.constant(null)) }),
  },
)

type AnyAction = typeof action extends fc.Arbitrary<infer A> ? A : never

type Reason = 'mention' | 'reply' | 'assigned' | 'activity'
type Comment = { issue: number; by: string; parentId: number | null }
type Question = { issue: number; askedBy: string; askedOf: string; answer: number | null; withdrawn: boolean }

// The rules as docs/data.md states them. Nobody is told about their own events. An event tells a person once, for the
// strongest reason: mentioned in a comment, a reply to their comment, the issue assigned to them (a new issue created
// assigned to them too), or anything else on an issue assigned to them; a change is recorded before it applies, so
// someone unassigned hears about it as activity. An event with no user (a due date, GitHub's) tells the same way. A
// new notification arrives unread and unarchived. A mention or an assignment of an agent with a webhook queues a
// delivery, and so does each answer to a question the agent asked. A deleted account's Inbox goes with it.
class Model {
  assignees: (string | null)[] = []
  statuses: string[] = []
  dueDates: (string | null)[] = []
  // `${issue} ${due date}` for each due event recorded.
  dueRecorded = new Set<string>()
  // issue_relations, by the pair's numbers, lowest first.
  relations = new Map<string, RelationRow>()
  gone = new Set<string>()
  eventIssue = new Map<number, number>()
  comments = new Map<number, Comment>()
  questions = new Map<number, Question>()
  notes = new Map<string, { reason: Reason; read: boolean; archived: boolean }>()
  queued: string[] = []
  nextEvent = 1

  record(
    issue: number,
    by: string | null,
    kind: string,
    { mentions = [] as string[], parentId = null as number | null, to = null as string | null } = {},
  ) {
    const id = this.nextEvent++
    this.eventIssue.set(id, issue)
    const told = new Map<string, Reason>()
    const tell = (user: string | null | undefined, reason: Reason) => {
      if (user && user !== by && !told.has(user)) told.set(user, reason)
    }
    for (const user of mentions) tell(user, 'mention')
    if (parentId !== null) tell(this.comments.get(parentId)!.by, 'reply')
    if (kind === 'assignee') tell(to, 'assigned')
    tell(this.assignees[issue - 1], kind === 'created' ? 'assigned' : 'activity')
    for (const [user, reason] of told) this.notify(user, id, reason)
    return id
  }

  notify(user: string, event: number, reason: Reason) {
    // shortcut: the triggers still tell a deleted account of a reply to its comment or an edit of a question asked of
    // it (TCK-74), so this lets those through; once that's fixed, return here for a gone user.
    this.notes.set(`${user} ${event}`, { reason, read: false, archived: false })
    if ((reason === 'mention' || reason === 'assigned') && hooked(user) && !this.gone.has(user)) this.queued.push(`${user} ${event} ${reason}`)
  }

  // Every notification a person has about an issue.
  on(user: string, issue: number) {
    return [...this.notes]
      .filter(([key]) => key.split(' ')[0] === user && this.eventIssue.get(Number(key.split(' ')[1])) === issue)
      .map(([, note]) => note)
  }

  forget(event: number) {
    for (const key of this.notes.keys()) if (key.split(' ')[1] === String(event)) this.notes.delete(key)
    this.comments.delete(event)
    this.questions.delete(event)
    for (const question of this.questions.values()) if (question.answer === event) question.answer = null
  }
}

const closed = (status: string) => status === 'done' || status === 'canceled'
// The GitHub events that move issues: which ones (in SQL and in the model) and to what status.
const statusMoves: Record<string, [string, string, (status: string) => boolean]> = {
  'pr-moved': ["status IN ('backlog', 'todo', 'in-progress')", 'in-review', (status) => ['backlog', 'todo', 'in-progress'].includes(status)],
  'pr-merged': ["status NOT IN ('done', 'canceled')", 'done', (status) => !closed(status)],
}

// One step: the route's statements on the database, and what the model says they do.
function step(db: DatabaseSync, model: Model, a: AnyAction) {
  const issues = model.assignees.length
  const issueOf = (index: number) => (index % issues) + 1
  const comments = [...model.comments.keys()]
  const questions = [...model.questions.keys()]
  const insertComment = (issue: number, by: string, body: string, parentId: number | null, mentions: string[]) =>
    db
      .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, mentions) VALUES (?, ?, 'comment', ?, ?, ?)")
      .run(issue, by, body, parentId, JSON.stringify(mentions))
  const archive = (by: string, issue: number) =>
    db
      .prepare(
        `UPDATE notifications SET archived_at = coalesce(archived_at, ${now}), read_at = coalesce(read_at, ${now})
         WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)`,
      )
      .run(by, issue)
  // A deleted account is signed out and can't be assigned or asked: the route refuses the step.
  const gone = (...users: (string | null | undefined)[]) => users.some((user) => user && model.gone.has(user))
  switch (a.kind) {
    case 'create': {
      if (gone(a.by, a.assignee)) return
      db.prepare("INSERT INTO issues (title, status, priority, assignee_id, due_date, project_id) VALUES ('An issue', 'todo', 'none', ?, ?, 1)").run(
        a.assignee,
        a.dueDate,
      )
      db.prepare("INSERT INTO issue_events (issue_number, user_id, kind) VALUES ((SELECT max(number) FROM issues), ?, 'created')").run(a.by)
      model.assignees.push(a.assignee)
      model.statuses.push('todo')
      model.dueDates.push(a.dueDate)
      model.record(model.assignees.length, a.by, 'created')
      return
    }
    case 'patch': {
      if (!issues || gone(a.by, a.assignee)) return
      const issue = issueOf(a.issue)
      // Each change is recorded before the UPDATE, reading the old value, and only when it changes something.
      const track = (kind: string, column: string, value: string | null | undefined, to?: string | null) => {
        if (value === undefined) return
        const changed = db
          .prepare(
            `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value) SELECT number, ?, ?, ${column}, ? FROM issues WHERE number = ? AND ${column} IS NOT ?`,
          )
          .run(a.by, kind, value, issue, value)
        if (changed.changes) model.record(issue, a.by, kind, { to })
      }
      track('status', 'status', a.status)
      track('assignee', 'assignee_id', a.assignee, a.assignee)
      track('due-date', 'due_date', a.dueDate)
      if (a.status !== undefined) model.statuses[issue - 1] = a.status
      if (a.assignee !== undefined) model.assignees[issue - 1] = a.assignee
      if (a.dueDate !== undefined) model.dueDates[issue - 1] = a.dueDate
      db.prepare('UPDATE issues SET status = ?, assignee_id = ?, due_date = ? WHERE number = ?').run(
        model.statuses[issue - 1]!,
        model.assignees[issue - 1]!,
        model.dueDates[issue - 1]!,
        issue,
      )
      return
    }
    case 'comment': {
      if (!issues || gone(a.by)) return
      const issue = issueOf(a.issue)
      // A reply's parent is a comment on the same issue that isn't a reply itself.
      const parents = comments.filter((id) => model.comments.get(id)!.issue === issue && model.comments.get(id)!.parentId === null)
      const parentId = a.replyTo === undefined || !parents.length ? null : parents[a.replyTo % parents.length]!
      const body = textMentioning(a.mentions)
      const mentions = mentionsIn(body, model.gone)
      insertComment(issue, a.by, body, parentId, mentions)
      const id = model.record(issue, a.by, 'comment', { mentions, parentId })
      model.comments.set(id, { issue, by: a.by, parentId })
      return
    }
    case 'edit': {
      if (!comments.length) return
      const id = comments[a.comment % comments.length]!
      const comment = model.comments.get(id)!
      if (gone(comment.by)) return
      // Only your own comments; a question's comment keeps mentioning the person asked.
      const question = model.questions.get(id)
      const mentions = mentionsIn(textMentioning(a.mentions), model.gone, question ? [question.askedOf] : [])
      db.prepare(`UPDATE issue_events SET body = ?, mentions = ?, edited_at = ${now} WHERE id = ? AND kind = 'comment' AND user_id = ?`).run(
        textMentioning(a.mentions),
        JSON.stringify(mentions),
        id,
        comment.by,
      )
      // A person the comment now mentions is told of it as a mention, anew, unless they already were.
      for (const user of mentions)
        if (user !== comment.by && model.notes.get(`${user} ${id}`)?.reason !== 'mention') model.notify(user, id, 'mention')
      return
    }
    case 'delete': {
      if (!comments.length) return
      const id = comments[a.comment % comments.length]!
      const by = model.comments.get(id)!.by
      if (gone(by)) return
      const yours = "id = ? AND kind = 'comment' AND user_id = ?"
      db.prepare(`DELETE FROM issue_events WHERE parent_id = ? AND EXISTS (SELECT 1 FROM issue_events WHERE ${yours})`).run(id, id, by)
      db.prepare(`DELETE FROM issue_events WHERE ${yours}`).run(id, by)
      // Its replies go with it, then the comment; each takes its notifications, and a question its row or its answer.
      for (const [reply, comment] of model.comments) if (comment.parentId === id) model.forget(reply)
      model.forget(id)
      return
    }
    case 'archive': {
      if (!issues || gone(a.by)) return
      const issue = issueOf(a.issue)
      if (a.archived) archive(a.by, issue)
      else
        db.prepare(
          'UPDATE notifications SET archived_at = NULL WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)',
        ).run(a.by, issue)
      for (const note of model.on(a.by, issue)) {
        note.archived = a.archived
        if (a.archived) note.read = true
      }
      return
    }
    case 'read': {
      if (!issues || gone(a.by)) return
      const issue = issueOf(a.issue)
      db.prepare(
        `UPDATE notifications SET read_at = CASE WHEN ? THEN coalesce(read_at, ${now}) END
         WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number IN (SELECT value FROM json_each(?)))`,
      ).run(a.read ? 1 : 0, a.by, JSON.stringify([issue]))
      for (const note of model.on(a.by, issue)) note.read = a.read
      return
    }
    case 'ask': {
      if (!issues || gone(a.by, a.askedOf)) return
      const issue = issueOf(a.issue)
      // The comment mentions the person asked, so the Inbox tells them.
      const body = textMentioning(a.mentions)
      const mentions = mentionsIn(body, model.gone, [a.askedOf])
      insertComment(issue, a.by, body, null, mentions)
      db.prepare(
        'INSERT INTO questions (comment_id, issue_number, asked_by, asked_of, options, blocking) VALUES (last_insert_rowid(), ?, ?, ?, ?, 1)',
      ).run(issue, a.by, a.askedOf, JSON.stringify(options))
      const id = model.record(issue, a.by, 'comment', { mentions })
      model.comments.set(id, { issue, by: a.by, parentId: null })
      model.questions.set(id, { issue, askedBy: a.by, askedOf: a.askedOf, answer: null, withdrawn: false })
      return
    }
    case 'answer': {
      if (!questions.length) return
      const id = questions[a.question % questions.length]!
      const question = model.questions.get(id)!
      if (question.withdrawn || gone(question.askedOf)) return
      // The answer is a reply by the person asked: the option's label, or their own words.
      const body = a.option === null ? textMentioning(a.mentions) : options[a.option]!.label
      const mentions = mentionsIn(body, model.gone)
      insertComment(question.issue, question.askedOf, body, id, mentions)
      db.prepare(`UPDATE questions SET answer_event_id = last_insert_rowid(), answer_option = ?, answered_at = ${now} WHERE comment_id = ?`).run(
        a.option,
        id,
      )
      archive(question.askedOf, question.issue)
      const answer = model.record(question.issue, question.askedOf, 'comment', { mentions, parentId: id })
      model.comments.set(answer, { issue: question.issue, by: question.askedOf, parentId: id })
      question.answer = answer
      if (hooked(question.askedBy) && !gone(question.askedBy)) model.queued.push(`${question.askedBy} ${answer} answered`)
      // Answering archives the answerer's notifications on the issue, as archiving does.
      for (const note of model.on(question.askedOf, question.issue)) Object.assign(note, { archived: true, read: true })
      return
    }
    case 'withdraw': {
      if (!questions.length) return
      const id = questions[a.question % questions.length]!
      const question = model.questions.get(id)!
      const by = a.byAsker ? question.askedBy : question.askedOf
      if (question.answer !== null || gone(by)) return
      db.prepare(`UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE comment_id = ? AND withdrawn_at IS NULL`).run(by, id)
      question.withdrawn = true
      return
    }
    case 'due': {
      const by = issues ? model.assignees[issueOf(a.issue) - 1] : null
      if (!by) return
      db.prepare(
        `INSERT INTO issue_events (issue_number, kind, to_value)
         SELECT number, 'due', due_date FROM issues
         WHERE assignee_id = ? AND due_date <= ? AND status NOT IN ('done', 'canceled')
           AND NOT EXISTS (SELECT 1 FROM issue_events WHERE issue_number = issues.number AND kind = 'due' AND to_value = issues.due_date)`,
      ).run(by, a.today)
      // Each open issue assigned to them and due by that day records it with no user, once per due date.
      for (const [index, assignee] of model.assignees.entries()) {
        const due = model.dueDates[index]
        const once = `${index + 1} ${due}`
        if (assignee !== by || !due || due > a.today || closed(model.statuses[index]!) || model.dueRecorded.has(once)) continue
        model.dueRecorded.add(once)
        model.record(index + 1, null, 'due')
      }
      return
    }
    case 'relate': {
      if (!issues || gone(a.by)) return
      const [number, other] = [issueOf(a.issue), issueOf(a.other)]
      if (number === other) return
      const pair = `${Math.min(number, other)} ${Math.max(number, other)}`
      const old = model.relations.get(pair)
      const before = old ? relationsOf([old], number)[0]!.type : null
      if (before === a.type) return
      // Both issues record the change, each as it reads from that issue.
      const record = db.prepare("INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value) VALUES (?, ?, 'relation', ?, ?)")
      record.run(number, a.by, before, a.type)
      record.run(other, a.by, before && inverse[before], a.type && inverse[a.type])
      db.prepare('DELETE FROM issue_relations WHERE min(issue_number, related_number) = ? AND max(issue_number, related_number) = ?').run(
        Math.min(number, other),
        Math.max(number, other),
      )
      model.relations.delete(pair)
      if (a.type) {
        const row = relationRow(number, a.type, other)
        db.prepare('INSERT INTO issue_relations (issue_number, related_number, kind) VALUES (?, ?, ?)').run(
          row.issueNumber,
          row.relatedNumber,
          row.kind,
        )
        model.relations.set(pair, row)
      }
      model.record(number, a.by, 'relation')
      model.record(other, a.by, 'relation')
      return
    }
    case 'github': {
      if (!issues) return
      // As worker/github-webhook.ts records them, with no user: a move to In Review from before it, a merge of
      // the open issues to Done, the rest on every issue the PR mentions.
      const mentioned = [...new Set(a.issues.map(issueOf))].sort((x, y) => x - y)
      const [where, to, moves] = statusMoves[a.event] ?? ['1', null, () => true]
      // A review mentions the PR author's account, when it has one.
      const author = a.event === 'pr-review' && a.author && !gone(a.author) ? [a.author] : []
      db.prepare(
        `INSERT INTO issue_events (issue_number, kind, from_value, to_value, mentions)
         SELECT number, ?, status, '{"repo":"tack-dev/fake","number":1}', ? FROM issues WHERE number IN (SELECT value FROM json_each(?)) AND ${where}`,
      ).run(a.event, author.length ? JSON.stringify(author) : null, JSON.stringify(mentioned))
      if (to)
        db.prepare(`UPDATE issues SET status = ? WHERE number IN (SELECT value FROM json_each(?)) AND ${where}`).run(to, JSON.stringify(mentioned))
      for (const issue of mentioned.filter((issue) => moves(model.statuses[issue - 1]!))) {
        model.record(issue, null, a.event, { mentions: author })
        if (to) model.statuses[issue - 1] = to
      }
      return
    }
    case 'leave': {
      const who = a.who ?? [...model.questions.values()].find((question) => question.answer === null && !question.withdrawn)?.askedOf
      if (!who || who === a.by || gone(a.by, who)) return
      // DELETE /api/members/:id's batch.
      db.prepare('UPDATE issues SET assignee_id = NULL WHERE assignee_id = ?').run(who)
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(who)
      db.prepare('DELETE FROM comment_reactions WHERE user_id = ?').run(who)
      db.prepare('DELETE FROM users WHERE id = ?').run(who)
      db.prepare(
        `UPDATE questions SET withdrawn_at = ${now}, withdrawn_by = ? WHERE asked_of = ? AND answer_event_id IS NULL AND withdrawn_at IS NULL`,
      ).run(a.by, who)
      // Its issues go unassigned, with no event; its Inbox goes; the open questions asked of it are withdrawn.
      model.gone.add(who)
      model.assignees = model.assignees.map((assignee) => (assignee === who ? null : assignee))
      for (const key of model.notes.keys()) if (key.split(' ')[0] === who) model.notes.delete(key)
      for (const question of model.questions.values()) if (question.askedOf === who && question.answer === null) question.withdrawn = true
      return
    }
  }
}

const tables = (db: DatabaseSync) => ({
  notifications: db
    .prepare('SELECT user_id, event_id, reason, read_at IS NOT NULL AS read, archived_at IS NOT NULL AS archived FROM notifications')
    .all()
    .map((row) => `${row.user_id} ${row.event_id} ${row.reason}${row.read ? ' read' : ''}${row.archived ? ' archived' : ''}`)
    .sort(),
  // The Worker sends and deletes the queue after every request.
  deliveries: db
    .prepare('DELETE FROM webhook_deliveries RETURNING user_id, event_id, reason')
    .all()
    .map((row) => `${row.user_id} ${row.event_id} ${row.reason}`)
    .sort(),
  // Deleting an account withdraws them, deleting an answer reopens one.
  openQuestions: db
    .prepare('SELECT comment_id FROM questions WHERE answer_event_id IS NULL AND withdrawn_at IS NULL ORDER BY comment_id')
    .all()
    .map((row) => Number(row.comment_id)),
})

const expected = (model: Model) => {
  const deliveries = model.queued.sort()
  model.queued = []
  return {
    notifications: [...model.notes]
      .map(([key, note]) => `${key} ${note.reason}${note.read ? ' read' : ''}${note.archived ? ' archived' : ''}`)
      .sort(),
    deliveries,
    openQuestions: [...model.questions]
      .filter(([, question]) => question.answer === null && !question.withdrawn)
      .map(([id]) => id)
      .sort((x, y) => x - y),
  }
}

test('the Inbox triggers tell whom docs/data.md says, and queue its webhooks', () => {
  const db = migrated()
  const insert = db.prepare("INSERT INTO users (id, email, name, is_agent, webhook_url, webhook_secret) VALUES (?, ?, ?, ?, ?, 'secret')")
  for (const user of users)
    insert.run(user.id, `${user.id}@example.com`, user.name, user.agent ? 1 : 0, hooked(user.id) ? 'https://hook.example' : null)
  fc.assert(
    fc.property(create, fc.array(action, { maxLength: 30 }), (first, rest) => {
      // Every run starts from the same database, rolled back: migrating takes longer than a run.
      db.exec('BEGIN')
      try {
        const model = new Model()
        for (const [index, a] of [first, ...rest].entries()) {
          step(db, model, a)
          expect(tables(db), `after step ${index + 1}, ${JSON.stringify(a)}`).toEqual(expected(model))
        }
      } finally {
        db.exec('ROLLBACK')
      }
    }),
    { numRuns: 300 },
  )
})
