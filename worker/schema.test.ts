import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { documentColors } from './document-input'
import { eventKinds } from './events'
import { labelColors, priorities, statuses } from './issue-input'
import { relationRow, relationTypes } from './relations'
import { tables } from './routes/backup'
import { texts } from './sweep-uploads'

// The schema as D1 builds it: every migration, in order, on an empty SQLite database.
function migrated() {
  const db = new DatabaseSync(':memory:')
  const folder = join(import.meta.dirname, '../migrations')
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(join(folder, file), 'utf8'))
  return db
}

// db/schema.sql holds the current version of every table, index and trigger, though a trigger can be redefined in
// several migrations. `pnpm test -u` rewrites it after a new migration.
test('db/schema.sql is the schema every migration leaves', async () => {
  const rows = migrated()
    .prepare(
      "SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY tbl_name, CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 0 WHEN 'index' THEN 1 ELSE 2 END, name",
    )
    .all() as { sql: string }[]
  await expect(rows.map(({ sql }) => `${sql};\n`).join('\n')).toMatchFileSnapshot('../db/schema.sql')
})

test("the database's CHECKs take every value the Worker accepts", () => {
  const db = migrated()
  const issue = db.prepare("INSERT INTO issues (title, status, priority) VALUES ('x', ?, ?)")
  for (const status of statuses) issue.run(status, 'none')
  for (const priority of priorities) issue.run('todo', priority)
  for (const color of labelColors) db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').run(color, color)
  for (const color of documentColors) db.prepare("INSERT INTO documents (title, author_id, color) VALUES ('x', 'ada', ?)").run(color)
  for (const kind of eventKinds) {
    db.prepare('INSERT INTO issue_events (issue_number, kind, body) VALUES (1, ?, ?)').run(kind, kind === 'comment' ? 'hi' : null)
  }
  for (const type of relationTypes) {
    const row = relationRow(1, type, 2)
    db.prepare('INSERT INTO issue_relations (issue_number, related_number, kind) VALUES (?, ?, ?)').run(row.issueNumber, row.relatedNumber, row.kind)
    db.exec('DELETE FROM issue_relations')
  }
})

test('a pair of issues holds one relation, whichever way round', () => {
  const db = migrated()
  db.exec("INSERT INTO issue_relations VALUES (1, 2, 'blocks')")
  expect(() => db.exec("INSERT INTO issue_relations VALUES (2, 1, 'related')")).toThrow()
  expect(() => db.exec("INSERT INTO issue_relations VALUES (3, 3, 'related')")).toThrow()
})

test('a project key is 2 to 5 capital letters or digits, starting with a letter', () => {
  const add = migrated().prepare("INSERT INTO projects (name, key) VALUES ('x', ?)")
  for (const key of ['WEB', 'OP1']) add.run(key)
  for (const key of ['web', '1AB', 'A-B', 'W', 'WEBSIT']) expect(() => add.run(key)).toThrow()
})

test('a due date is a day SQLite writes back the same, or NULL', () => {
  const db = migrated()
  const add = db.prepare("INSERT INTO issues (title, status, priority, due_date) VALUES ('x', 'todo', 'none', ?)")
  for (const day of [null, '2026-12-31', '2028-02-29', '0001-01-01']) add.run(day)
  for (const day of ['2026-02-30', '1900-02-29', '2026-12-31T00:00', ' 2026-12-31', '2026-1-31', '']) expect(() => add.run(day)).toThrow()
})

// Text columns that never hold Markdown someone writes, so never an uploaded image: names, ids, times, keys, values.
const holdsNoImages: Record<string, string[]> = {
  agent_sign_in_codes: ['code_hash', 'expires_at', 'user_id'],
  check_runs: ['completed_at', 'conclusion', 'head_sha', 'name', 'repo', 'started_at', 'status', 'updated_at', 'url'],
  comment_reactions: ['created_at', 'emoji', 'user_id'],
  commit_statuses: ['context', 'repo', 'sha', 'state', 'updated_at', 'url'],
  commits: ['author', 'message', 'pushed_at', 'repo', 'sha', 'url'],
  github_app: ['client_id', 'client_secret', 'created_at', 'html_url', 'owner', 'private_key', 'slug', 'webhook_secret'],
  github_installations: ['account', 'account_type', 'created_at'],
  github_repo_names: ['name', 'seen_at'],
  github_repos: ['full_name'],
  documents: ['author_id', 'color', 'created_at', 'icon', 'last_edited_by', 'title', 'updated_at'],
  invites: ['created_at', 'email', 'expires_at', 'id', 'invited_by', 'token_hash'],
  issue_events: ['created_at', 'edited_at', 'from_value', 'kind', 'mentions', 'to_value', 'user_id'],
  issue_commits: ['repo', 'sha'],
  issue_former_keys: ['key'],
  issue_labels: ['label_name'],
  issue_parts: ['version'],
  issue_pull_requests: ['repo'],
  issue_relations: ['kind'],
  issues: ['agent_call_at', 'assignee_id', 'completed_at', 'created_at', 'due_date', 'priority', 'status', 'title', 'updated_at'],
  labels: ['color', 'name'],
  notifications: ['archived_at', 'created_at', 'read_at', 'reason', 'user_id'],
  project_former_keys: ['key'],
  projects: ['created_at', 'key', 'name'],
  pull_request_reviews: ['repo', 'reviewer', 'state', 'updated_at'],
  questions: ['answered_at', 'asked_by', 'asked_of', 'options', 'relayed_by', 'withdrawn_at', 'withdrawn_by'],
  pull_requests: ['author', 'changed_at', 'head_sha', 'repo', 'state', 'title', 'updated_at', 'url'],
  uploads: ['id', 'last_seen', 'uploaded_at', 'uploaded_by'],
  email_deliveries: ['reason', 'user_id'],
  users: [
    'created_at',
    'email',
    'email_settings',
    'github_login',
    'id',
    'last_call_at',
    'name',
    'password_hash',
    'token_hash',
    'webhook_secret',
    'webhook_url',
  ],
  webhook_deliveries: ['reason', 'user_id'],
}

test("every text column is in the upload sweep's texts or holds no images, so a new one can't lose its images", () => {
  const swept = [...texts.matchAll(/SELECT (\w+)(?: AS \w+)? FROM (\w+)/g)].map(([, column, table]) => `${table}.${column}`)
  const placed = [...swept, ...Object.entries(holdsNoImages).flatMap(([table, columns]) => columns.map((column) => `${table}.${column}`))]
  const columns = migrated()
    .prepare(
      "SELECT m.name AS tableName, p.name AS column FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name NOT LIKE 'sqlite%' AND m.name <> 'd1_migrations' AND upper(p.type) = 'TEXT'",
    )
    .all() as { tableName: string; column: string }[]
  expect(columns.map(({ tableName, column }) => `${tableName}.${column}`).toSorted()).toEqual(placed.toSorted())
})

// Tables an export leaves out, with why in routes/backup.ts.
const notBackedUp = [
  'agent_sign_in_codes',
  'check_runs',
  'commit_statuses',
  'email_deliveries',
  'github_app',
  'github_installations',
  'github_repo_names',
  'github_repos',
  'invites',
  'issue_parts',
  'notifications',
  'webhook_deliveries',
]

test("every table is in the export or left out by name, so a new one can't go missing from backups", () => {
  const all = migrated().prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%'").all() as { name: string }[]
  expect(all.map(({ name }) => name).toSorted()).toEqual([...tables, ...notBackedUp].toSorted())
})

test("a question goes with its comment, reopens when its answer goes (relayed or not), and an answer queues the asking agent's webhook", () => {
  const db = migrated()
  db.exec(`INSERT INTO users (id, email, name, is_agent, webhook_url, webhook_secret) VALUES ('claude', 'c@x', 'Claude', 1, 'https://hook.test', 's');
    INSERT INTO users (id, email, name) VALUES ('nick', 'n@x', 'Nick');
    INSERT INTO issue_events (id, issue_number, user_id, kind, body) VALUES (1, 1, 'claude', 'comment', 'Q1?'), (2, 1, 'nick', 'comment', 'Q2?');
    INSERT INTO questions (comment_id, issue_number, asked_by, asked_of, options, blocking) VALUES (1, 1, 'claude', 'nick', '[]', 1), (2, 1, 'nick', 'nick', '[]', 1)`)
  const deliveries = () => db.prepare('SELECT user_id AS who, event_id AS event, reason FROM webhook_deliveries ORDER BY id').all()
  const answer = (question: number, reply: number) => {
    db.prepare("INSERT INTO issue_events (id, issue_number, user_id, kind, body, parent_id) VALUES (?, 1, 'nick', 'comment', 'A', ?)").run(
      reply,
      question,
    )
    db.prepare('UPDATE questions SET answer_event_id = ?, answer_option = 0, answered_at = 1 WHERE comment_id = ?').run(reply, question)
  }

  answer(1, 3)
  answer(2, 4)
  db.exec('UPDATE questions SET answer_option = 1 WHERE comment_id = 1')
  answer(1, 5)
  expect(deliveries()).toEqual([
    { who: 'claude', event: 3, reason: 'answered' },
    { who: 'claude', event: 5, reason: 'answered' },
  ])

  db.exec("UPDATE questions SET relayed_by = 'claude' WHERE comment_id = 1")
  db.exec('DELETE FROM issue_events WHERE id = 5')
  expect(
    db
      .prepare(
        'SELECT answer_event_id AS answer, answer_option AS option, answered_at AS at, relayed_by AS relayedBy FROM questions WHERE comment_id = 1',
      )
      .get(),
  ).toEqual({ answer: null, option: null, at: null, relayedBy: null })
  db.exec('DELETE FROM issue_events WHERE id = 2')
  expect(db.prepare('SELECT comment_id AS id FROM questions').all()).toEqual([{ id: 1 }])

  // queue_webhook survives 0032's rebuild of webhook_deliveries.
  db.exec("INSERT INTO issue_events (id, issue_number, user_id, kind, body, mentions) VALUES (6, 1, 'nick', 'comment', '@Claude', '[\"claude\"]')")
  expect(deliveries().at(-1)).toEqual({ who: 'claude', event: 6, reason: 'mention' })
})
