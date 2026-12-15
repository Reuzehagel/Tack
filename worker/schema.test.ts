import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { documentColors } from './document-input'
import { eventKinds } from './events'
import { labelColors, priorities, statuses } from './issue-input'
import { relationRow, relationTypes } from './relations'
import { texts } from './sweep-uploads'

// The schema as D1 builds it: every migration, in order, on an empty SQLite database.
function migrated() {
  const db = new DatabaseSync(':memory:')
  const folder = join(import.meta.dirname, '../migrations')
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(join(folder, file), 'utf8'))
  return db
}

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
  check_runs: ['conclusion', 'head_sha', 'name', 'repo', 'status', 'updated_at'],
  comment_reactions: ['created_at', 'emoji', 'user_id'],
  commit_statuses: ['context', 'repo', 'sha', 'state', 'updated_at'],
  commits: ['author', 'message', 'pushed_at', 'repo', 'sha', 'url'],
  github_app: ['client_id', 'client_secret', 'created_at', 'html_url', 'owner', 'private_key', 'slug', 'webhook_secret'],
  github_installations: ['account', 'account_type', 'created_at'],
  github_repos: ['full_name'],
  documents: ['author_id', 'color', 'created_at', 'icon', 'last_edited_by', 'title', 'updated_at'],
  invites: ['created_at', 'email', 'expires_at', 'id', 'invited_by', 'token_hash'],
  issue_events: ['created_at', 'edited_at', 'from_value', 'kind', 'mentions', 'to_value', 'user_id'],
  issue_commits: ['repo', 'sha'],
  issue_former_keys: ['key'],
  issue_labels: ['label_name'],
  issue_pull_requests: ['repo'],
  issue_relations: ['kind'],
  issues: ['assignee_id', 'completed_at', 'created_at', 'due_date', 'priority', 'status', 'title', 'updated_at'],
  labels: ['color', 'name'],
  notifications: ['archived_at', 'created_at', 'read_at', 'reason', 'user_id'],
  project_former_keys: ['key'],
  projects: ['created_at', 'key', 'name'],
  pull_request_reviews: ['repo', 'reviewer', 'state', 'updated_at'],
  pull_requests: ['author', 'head_sha', 'repo', 'state', 'title', 'updated_at', 'url'],
  uploads: ['id', 'last_seen', 'uploaded_at', 'uploaded_by'],
  users: ['created_at', 'email', 'github_login', 'id', 'name', 'password_hash', 'token_hash', 'webhook_secret', 'webhook_url'],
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
  expect(swept).toEqual(['issues.description', 'issue_events.body', 'documents.content', 'users.avatar_url'])
  expect(columns.map(({ tableName, column }) => `${tableName}.${column}`).toSorted()).toEqual(placed.toSorted())
})
