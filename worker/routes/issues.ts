// Issues: the list the app loads, creating and changing one (with its activity), how issues relate, and an issue's
// activity feed. Comments are comments.ts, its pull requests and commits pull-requests.ts.
import { checkBase } from '../base-text'
import { editProblem, editSql } from '../edit'
import type { EventKind } from '../events'
import { type IssueInput, type IssuePatch, parseIssuePatch, parseNewIssue } from '../issue-input'
import { PART, type PartVersion, partVersions, partsHeader, partsToSend } from '../issue-parts'
import { maxDescription } from '../limits'
import { type RelationRow, type RelationType, inverse, parseRelation, relationRow, relationsOf } from '../relations'
import { refuseWhen, wasRefused } from '../refuse'
import { keyOf, now } from '../sql'
import { nulProblem } from '../text'
import { textVersion } from '../text-version'
import { type EventRow, eventColumns, toEvent } from './activity'
import { type ProjectRow, selectProjects, toProject } from './projects'
import { type Context, type Route, error, readJson } from './table'

type IssueRow = {
  number: number
  title: string
  description: string
  status: string
  priority: string
  assigneeId: string | null
  parentNumber: number | null
  dueDate: string | null
  projectId: number
  sortOrder: number
  key: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
  labels: string
  documents: string
  formerKeys: string
  heardAt: string | null
}

// An in-progress issue's agent was last heard from (TCK-147): the newest of its last MCP call that named the issue, its
// own last event on it and the last commit pushed for it. Null for any other issue.
const heardAt = `CASE WHEN issues.status = 'in-progress' AND (SELECT is_agent FROM users WHERE id = issues.assignee_id) = 1 THEN nullif(max(
    coalesce(issues.agent_call_at, ''),
    coalesce((SELECT max(created_at) FROM issue_events WHERE issue_number = issues.number AND user_id = issues.assignee_id), ''),
    coalesce((SELECT max(pushed_at) FROM issue_commits JOIN commits USING (repo, sha) WHERE issue_number = issues.number), '')), '') END`

const issueColumns = `number, title, description, status, priority, assignee_id AS assigneeId, parent_number AS parentNumber, due_date AS dueDate,
    project_id AS projectId, sort_order AS sortOrder, ${keyOf('issues')} AS key, created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt,
    (SELECT json_group_array(label_name) FROM issue_labels WHERE issue_number = issues.number) AS labels,
    (SELECT json_group_array(document_id) FROM issue_documents WHERE issue_number = issues.number) AS documents,
    (SELECT json_group_array(key) FROM issue_former_keys WHERE issue_number = issues.number) AS formerKeys,
    ${heardAt} AS heardAt`
const selectIssues = `SELECT ${issueColumns} FROM issues`

// Only these columns can be written, so building SET from a parsed patch is safe.
const columns: Record<keyof IssueInput | 'sortOrder', string> = {
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee_id',
  parentNumber: 'parent_number',
  dueDate: 'due_date',
  sortOrder: 'sort_order',
}

const trackedFields: Partial<Record<keyof typeof columns, EventKind>> = {
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee',
  parentNumber: 'parent',
  dueDate: 'due-date',
}

const selectRelations = 'SELECT issue_number AS issueNumber, related_number AS relatedNumber, kind FROM issue_relations'

// relations: the rows that name this issue, and maybe others.
const toIssue = (row: IssueRow, relations: RelationRow[]) => ({
  ...row,
  labels: JSON.parse(row.labels) as string[],
  documents: JSON.parse(row.documents) as number[],
  formerKeys: JSON.parse(row.formerKeys) as string[],
  relations: relationsOf(relations, row.number),
})

// Starts every part's version (worker/issue-parts.ts), so a deploy that changes what an issue says, in the SQL or in
// toIssue, sends each tab every part once more instead of leaving it issues of the old shape.
const sample = { number: 2, labels: '["b","a"]', documents: '[2,1]', formerKeys: '["B-1","A-1"]' } as IssueRow
const sampleRelations: RelationRow[] = [
  { issueNumber: 2, relatedNumber: 3, kind: 'related' },
  { issueNumber: 2, relatedNumber: 1, kind: 'blocks' },
  { issueNumber: 4, relatedNumber: 2, kind: 'blocks' },
  { issueNumber: 2, relatedNumber: 5, kind: 'duplicate' },
  { issueNumber: 6, relatedNumber: 2, kind: 'duplicate' },
]
const shape = textVersion(issueColumns + JSON.stringify(toIssue(sample, sampleRelations))).slice(-4)

// The list's two big reads when a tab holds some parts already: only the parts it lacks.
const stale = `WITH stale AS MATERIALIZED (SELECT id FROM (${partVersions}) WHERE stale)`
const inStale = (column: string) => `${column} BETWEEN stale.id * ${PART} AND stale.id * ${PART} + ${PART - 1}`
const staleIssues = `${stale} SELECT ${issueColumns} FROM stale CROSS JOIN issues WHERE ${inStale('number')} ORDER BY number`
const staleRelations = `${stale} ${selectRelations} WHERE rowid IN (
    SELECT link.rowid FROM stale CROSS JOIN issue_relations AS link WHERE ${inStale('link.issue_number')}
    UNION ALL SELECT link.rowid FROM stale CROSS JOIN issue_relations AS link WHERE ${inStale('link.related_number')}) ORDER BY rowid`

async function getIssue(db: D1Database, number: number) {
  const [issue, relations] = await db.batch<unknown>([
    db.prepare(`${selectIssues} WHERE number = ?`).bind(number),
    db.prepare(`${selectRelations} WHERE issue_number = ?1 OR related_number = ?1 ORDER BY rowid`).bind(number),
  ])
  const row = issue!.results[0] as IssueRow | undefined
  return row && toIssue(row, relations!.results as RelationRow[])
}

async function allExist(db: D1Database, column: 'labels.name' | 'documents.id', values: unknown[] = []) {
  if (values.length === 0) return true
  const found = await db
    .prepare(`SELECT count(*) AS n FROM ${column.split('.')[0]} WHERE ${column} IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(values))
    .first<{ n: number }>()
  return found?.n === values.length
}

// Why `parent` can't be the parent of issue `child` (absent for a new issue), or null when it can: it must be an
// issue, and neither the child nor one of the child's sub-issues, so following parents never loops.
const ancestors = `WITH RECURSIVE up (number) AS (SELECT number FROM issues WHERE number = ?1
         UNION SELECT parent_number FROM issues JOIN up USING (number) WHERE parent_number IS NOT NULL)`
async function parentProblem(db: D1Database, parent: number | null | undefined, child?: number) {
  if (parent === null || parent === undefined) return null
  const { results } = await db.prepare(`${ancestors} SELECT number FROM up`).bind(parent).all<{ number: number }>()
  if (results.length === 0) return 'parentNumber is not an issue'
  return results.some((row) => row.number === child) ? "parentNumber can't be the issue itself or one of its sub-issues" : null
}

// True as SQL when adding labels (?2) and then taking some off (?3) leaves issue ?1 with more than the parser allows a
// whole set, and more than it had: an issue already over the limit can still lose some.
const maxLabels = 20
const tooManyLabels = `(SELECT count(*) FROM (SELECT label_name FROM issue_labels WHERE issue_number = ?1
    UNION SELECT value FROM json_each(?2) EXCEPT SELECT value FROM json_each(?3)))
  > max(${maxLabels}, (SELECT count(*) FROM issue_labels WHERE issue_number = ?1))`

// What a new or changed issue points at that isn't there, or null. child: the issue changed, absent for a new one.
async function referenceProblem(
  db: D1Database,
  { assigneeId, projectId, labels, addLabels, removeLabels, documents, parentNumber }: IssuePatch,
  child?: number,
) {
  if (assigneeId && !(await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(assigneeId).first())) return 'assigneeId is not a user'
  if (projectId !== undefined && !(await db.prepare('SELECT 1 FROM projects WHERE id = ?').bind(projectId).first())) {
    return 'projectId is not a project'
  }
  if (!(await allExist(db, 'labels.name', labels))) return 'labels must name existing labels'
  if (!(await allExist(db, 'labels.name', addLabels))) return 'addLabels must name existing labels'
  if (addLabels && child !== undefined) {
    const binds = [child, JSON.stringify(addLabels), JSON.stringify(removeLabels ?? [])]
    const over = await db
      .prepare(`SELECT ${tooManyLabels} AS over`)
      .bind(...binds)
      .first<{ over: number }>()
    if (over?.over) return `An issue can have up to ${maxLabels} labels`
  }
  if (!(await allExist(db, 'documents.id', documents))) return 'documents must name existing documents'
  return parentProblem(db, parentNumber, child)
}

async function patchIssue({ request, db, user, params }: Context) {
  const parsed = parseIssuePatch(await readJson(request))
  if (!parsed.ok) return error(400, parsed.error)
  const { labels, documents, projectId, edit, addLabels, removeLabels, ...patch } = parsed.value
  const badTitle = nulProblem('title', patch.title)
  if (badTitle) return error(400, badTitle)
  const number = Number(params[0])
  const missing = await referenceProblem(db, parsed.value, number)
  if (missing) return error(400, missing)
  const texts = { title: patch.title, description: patch.description }
  const base = await checkBase(db, request, 'issues WHERE number', number, texts)
  if (base.answer) return base.answer
  // The edit goes first, on its own: one that can't apply (old not there once, or too long) changes nothing else.
  if (edit) {
    const sql = editSql('description', edit, maxDescription)
    const edited = await db
      .prepare(`UPDATE issues SET description = ${sql.text}, updated_at = ${now} WHERE number = ?3 AND ${sql.applies} RETURNING number`)
      .bind(edit.old ?? null, edit.new, number)
      .first()
    if (!edited) {
      const problem = await editProblem(db, 'issues WHERE number', 'description', number, edit, maxDescription)
      return problem ? error(400, problem) : error(404, 'No such issue')
    }
    if (Object.keys(parsed.value).length === 1) return Response.json(await getIssue(db, number))
  }
  const fields = Object.entries(patch) as [keyof typeof columns, unknown][]
  const set = fields.map(([field]) => `${columns[field]} = ?`)
  // A move in Manual ordering isn't an edit: a patch of sortOrder alone leaves updated_at, so renumbering a group
  // doesn't reshuffle the list ordered by last updated.
  if (Object.keys(parsed.value).some((field) => field !== 'sortOrder')) set.push(`updated_at = ${now}`)
  // Each change is recorded before the UPDATE runs, so it reads the old value; a field set to what it was records nothing.
  const events = [
    ...fields.flatMap(([field, value]) => {
      const kind = trackedFields[field]
      if (!kind) return []
      const column = columns[field]
      return [
        db
          .prepare(
            `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
             SELECT number, ?, ?, ${column}, ? FROM issues WHERE number = ? AND ${column} IS NOT ?`,
          )
          .bind(user.id, kind, value, number, value),
      ]
    }),
    // The new set: the one sent, or the current one with addLabels added and then removeLabels taken off.
    ...(labels || addLabels || removeLabels
      ? [
          db
            .prepare(
              `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
               SELECT * FROM (
                 SELECT number, ?, 'labels',
                   (SELECT json_group_array(label_name) FROM (SELECT label_name FROM issue_labels WHERE issue_number = issues.number ORDER BY label_name)) AS old_labels,
                   ${
                     labels
                       ? '?'
                       : `(SELECT json_group_array(name) FROM (SELECT label_name AS name FROM issue_labels WHERE issue_number = issues.number
                            UNION SELECT value FROM json_each(?) EXCEPT SELECT value FROM json_each(?) ORDER BY name))`
                   } AS new_labels
                 FROM issues WHERE number = ?
               ) WHERE old_labels IS NOT new_labels`,
            )
            .bind(
              user.id,
              ...(labels ? [JSON.stringify([...labels].sort())] : [JSON.stringify(addLabels ?? []), JSON.stringify(removeLabels ?? [])]),
              number,
            ),
        ]
      : []),
  ]
  // A move, recorded first so the event reads the old project. Migration 0013's trigger keeps the old key and numbers
  // the issue in its new project; key_number is cleared in the same UPDATE so the old number can't clash with an
  // issue already in that project.
  const move =
    projectId === undefined
      ? []
      : [
          db
            .prepare(
              `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
               SELECT number, ?, 'project', project_id, ? FROM issues WHERE number = ? AND project_id IS NOT ?`,
            )
            .bind(user.id, projectId, number, projectId),
          db
            .prepare('UPDATE issues SET project_id = ?, key_number = NULL WHERE number = ? AND project_id IS NOT ?')
            .bind(projectId, number, projectId),
        ]
  // The checks above that another request can break before the batch: two issues made each other's parent at once, labels
  // added side by side, or a text saved over one that just changed.
  const guards = [
    ...base.guards,
    ...(patch.parentNumber ? [refuseWhen(db, `EXISTS (${ancestors} SELECT 1 FROM up WHERE number = ?2)`, patch.parentNumber, number)] : []),
    ...(addLabels ? [refuseWhen(db, tooManyLabels, number, JSON.stringify(addLabels), JSON.stringify(removeLabels ?? []))] : []),
  ]
  // One batch runs as one transaction, so the label set never ends up half replaced.
  let results: D1Result[]
  try {
    results = await db.batch([
      ...guards,
      ...move,
      ...events,
      db.prepare(`UPDATE issues SET ${set.join(', ')} WHERE number = ? RETURNING number`).bind(...fields.map(([, value]) => value), number),
      ...(labels
        ? [
            db.prepare('DELETE FROM issue_labels WHERE issue_number = ?').bind(number),
            ...labels.map((name) =>
              db.prepare('INSERT INTO issue_labels (issue_number, label_name) SELECT number, ? FROM issues WHERE number = ?').bind(name, number),
            ),
          ]
        : []),
      ...(addLabels ?? []).map((name) =>
        db.prepare('INSERT OR IGNORE INTO issue_labels (issue_number, label_name) SELECT number, ? FROM issues WHERE number = ?').bind(name, number),
      ),
      ...(removeLabels
        ? [
            db
              .prepare('DELETE FROM issue_labels WHERE issue_number = ? AND label_name IN (SELECT value FROM json_each(?))')
              .bind(number, JSON.stringify(removeLabels)),
          ]
        : []),
      ...(documents
        ? [
            db.prepare('DELETE FROM issue_documents WHERE issue_number = ?').bind(number),
            ...documents.map((id) =>
              db.prepare('INSERT INTO issue_documents (issue_number, document_id) SELECT number, ? FROM issues WHERE number = ?').bind(id, number),
            ),
          ]
        : []),
    ])
  } catch (cause) {
    if (!wasRefused(cause)) throw cause
    const { answer } = await checkBase(db, request, 'issues WHERE number', number, texts)
    if (answer) return answer
    const problem = await referenceProblem(db, parsed.value, number)
    return problem ? error(400, problem) : error(409, 'The issue changed meanwhile. Try again.')
  }
  const updated = results[guards.length + move.length + events.length]
  if (updated!.results.length === 0) return error(404, 'No such issue')
  return Response.json(await getIssue(db, number))
}

// Sets how two issues relate (PUT, with the type as it reads from the first), or takes the relation away (DELETE).
// A pair has at most one relation, so setting one replaces any other. Both issues record the change, and the
// answer is both issues.
async function relateIssues({ request, db, user, params }: Context) {
  const [number, other] = [Number(params[0]), Number(params[1])]
  let type: RelationType | null = null
  if (request.method === 'PUT') {
    const parsed = parseRelation(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    type = parsed.value
  }
  if (number === other) return error(400, "An issue can't be related to itself")
  const found = await db.prepare('SELECT count(*) AS n FROM issues WHERE number IN (?, ?)').bind(number, other).first<{ n: number }>()
  if (found?.n !== 2) return error(404, 'No such issue')
  const pair = 'min(issue_number, related_number) = min(?1, ?2) AND max(issue_number, related_number) = max(?1, ?2)'
  const old = await db.prepare(`${selectRelations} WHERE ${pair}`).bind(number, other).first<RelationRow>()
  const before = old ? relationsOf([old], number)[0]!.type : null
  if (before !== type) {
    const json = (to: number, value: RelationType | null) => value && JSON.stringify({ type: value, number: to })
    const record = (issue: number, to: number, from: RelationType | null, next: RelationType | null) =>
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value) VALUES (?, ?, 'relation', ?, ?)")
        .bind(issue, user.id, json(to, from), json(to, next))
    const row = type && relationRow(number, type, other)
    await db.batch([
      record(number, other, before, type),
      record(other, number, before && inverse[before], type && inverse[type]),
      db.prepare(`DELETE FROM issue_relations WHERE ${pair}`).bind(number, other),
      ...(row
        ? [
            db
              .prepare('INSERT INTO issue_relations (issue_number, related_number, kind) VALUES (?, ?, ?)')
              .bind(row.issueNumber, row.relatedNumber, row.kind),
          ]
        : []),
      db.prepare(`UPDATE issues SET updated_at = ${now} WHERE number IN (?, ?)`).bind(number, other),
    ])
  }
  return Response.json([await getIssue(db, number), await getIssue(db, other)])
}

const issuePath = /^\/api\/issues\/(\d+)$/
const relationPath = /^\/api\/issues\/(\d+)\/relations\/(\d+)$/

export const issueRoutes: Route[] = [
  [
    'GET',
    '/api/issues',
    async ({ request, db }) => {
      const held = request.headers.get(partsHeader)
      const versions = [JSON.stringify((held ?? '').split(',')), shape]
      const everything = held === null || held === 'none'
      // One batch reads one state of the database, so each version is of the issues sent with it.
      const [issues, labels, users, relations, projects, parts] = await db.batch<unknown>([
        everything ? db.prepare(`${selectIssues} ORDER BY number`) : db.prepare(staleIssues).bind(...versions),
        db.prepare('SELECT name, color FROM labels'),
        db.prepare('SELECT id, name, avatar_url AS avatarUrl, is_agent AS agent FROM users ORDER BY name'),
        everything ? db.prepare(`${selectRelations} ORDER BY rowid`) : db.prepare(staleRelations).bind(...versions),
        db.prepare(`${selectProjects} ORDER BY id`),
        db.prepare(`${partVersions} ORDER BY id`).bind(...versions),
      ])
      const related = new Map<number, RelationRow[]>()
      for (const row of relations!.results as RelationRow[]) {
        for (const number of [row.issueNumber, row.relatedNumber]) related.set(number, [...(related.get(number) ?? []), row])
      }
      const all = (issues!.results as IssueRow[]).map((row) => toIssue(row, related.get(row.number) ?? []))
      return Response.json({
        ...(held === null ? { issues: all } : { parts: partsToSend(parts!.results as PartVersion[], all) }),
        // As the app sorts them after an edit; SQLite's order puts Zed before apple.
        labels: (labels!.results as { name: string }[]).toSorted((a, b) => a.name.localeCompare(b.name)),
        users: (users!.results as { agent: number }[]).map((user) => ({ ...user, agent: user.agent === 1 })),
        projects: (projects!.results as ProjectRow[]).map(toProject),
      })
    },
  ],

  [
    'POST',
    '/api/issues',
    async ({ request, db, user }) => {
      const parsed = parseNewIssue(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      const {
        title,
        description,
        status,
        priority,
        assigneeId,
        parentNumber,
        dueDate,
        projectId,
        sortOrder,
        labels = [],
        documents = [],
      } = parsed.value
      const badTitle = nulProblem('title', title)
      if (badTitle) return error(400, badTitle)
      const missing = await referenceProblem(db, parsed.value)
      if (missing) return error(400, missing)
      // One batch is one transaction, so the newest issue is the one it just inserted.
      const newest = '(SELECT max(number) FROM issues)'
      // Without a project, the first open one. Its number in the project comes from migration 0013's trigger, and without a
      // place, migration 0021's trigger puts it above every other issue.
      const [created] = await db.batch<{ number: number }>([
        db
          .prepare(
            `INSERT INTO issues (title, description, status, priority, assignee_id, parent_number, due_date, sort_order, project_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, coalesce(?, (SELECT min(id) FROM projects WHERE archived = 0))) RETURNING number`,
          )
          .bind(title, description, status, priority, assigneeId, parentNumber, dueDate, sortOrder ?? null, projectId ?? null),
        db.prepare(`INSERT INTO issue_events (issue_number, user_id, kind) VALUES (${newest}, ?, 'created')`).bind(user.id),
        ...labels.map((name) => db.prepare(`INSERT INTO issue_labels (issue_number, label_name) VALUES (${newest}, ?)`).bind(name)),
        ...documents.map((id) => db.prepare(`INSERT INTO issue_documents (issue_number, document_id) VALUES (${newest}, ?)`).bind(id)),
      ])
      return Response.json(await getIssue(db, created!.results[0]!.number), { status: 201 })
    },
  ],

  [
    'GET',
    issuePath,
    async ({ db, params }) => {
      const issue = await getIssue(db, Number(params[0]))
      return issue ? Response.json(issue) : error(404, 'No such issue')
    },
  ],
  ['PATCH', issuePath, patchIssue],
  ['PUT', relationPath, relateIssues],
  ['DELETE', relationPath, relateIssues],

  [
    'GET',
    /^\/api\/issues\/(\d+)\/activity$/,
    async ({ db, params }) => {
      const { results } = await db
        .prepare(`SELECT ${eventColumns} FROM issue_events WHERE issue_number = ? ORDER BY id`)
        .bind(Number(params[0]))
        .all<EventRow>()
      return Response.json(results.map(toEvent))
    },
  ],
]
