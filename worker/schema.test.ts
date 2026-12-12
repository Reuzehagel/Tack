import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { documentColors } from './document-input'
import { eventKinds } from './events'
import { labelColors, priorities, statuses } from './issue-input'
import { relationRow, relationTypes } from './relations'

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

test('the Inbox triggers tell the assignee and whoever is mentioned, never the one who acted', () => {
  const db = migrated()
  db.exec("INSERT INTO issues (title, status, priority, assignee_id) VALUES ('x', 'todo', 'none', 'ada')")
  const comment = db.prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, mentions) VALUES (1, ?, 'comment', 'hi', ?) RETURNING id")
  const notified = () => db.prepare('SELECT user_id AS who, reason FROM notifications ORDER BY user_id').all()

  const { id } = comment.get('grace', '["alan", "grace"]') as { id: number }
  expect(notified()).toEqual([
    { who: 'ada', reason: 'activity' },
    { who: 'alan', reason: 'mention' },
  ])
  comment.get('ada', null)
  expect(notified()).toHaveLength(2)
  db.prepare('DELETE FROM issue_events WHERE id = ?').run(id)
  expect(notified()).toEqual([])
})

test('an issue is numbered in its project, and a move keeps its old key and never reuses a number', () => {
  const db = migrated()
  db.exec("INSERT INTO projects (name, key) VALUES ('Website', 'WEB'), ('Ops', 'OP1')")
  expect(() => db.exec("INSERT INTO projects (name, key) VALUES ('x', 'web'), ('x', '1AB'), ('x', 'A-B'), ('x', 'W'), ('x', 'WEBSIT')")).toThrow()
  const add = db.prepare("INSERT INTO issues (title, status, priority, project_id) VALUES ('x', 'todo', 'none', ?)")
  for (const project of [1, 2, 2, 1]) add.run(project)
  const keys = () =>
    db.prepare("SELECT number, (SELECT key FROM projects WHERE id = project_id) || '-' || key_number AS key FROM issues ORDER BY number").all().map((row) => row.key)
  expect(keys()).toEqual(['TCK-1', 'WEB-1', 'WEB-2', 'TCK-2'])

  db.exec('UPDATE issues SET project_id = 2, key_number = NULL WHERE number = 1')
  db.exec('UPDATE issues SET project_id = 1, key_number = NULL WHERE number = 1')
  add.run(2)
  expect(keys()).toEqual(['TCK-3', 'WEB-1', 'WEB-2', 'TCK-2', 'WEB-4'])
  expect(db.prepare('SELECT key FROM issue_former_keys WHERE issue_number = 1 ORDER BY key').all().map((row) => row.key)).toEqual(['TCK-1', 'WEB-3'])
})

test('a due date is a day SQLite writes back the same, or NULL', () => {
  const db = migrated()
  const add = db.prepare("INSERT INTO issues (title, status, priority, due_date) VALUES ('x', 'todo', 'none', ?)")
  for (const day of [null, '2026-12-31', '2028-02-29', '0001-01-01']) add.run(day)
  for (const day of ['2026-02-30', '1900-02-29', '2026-12-31T00:00', ' 2026-12-31', '2026-1-31', '']) expect(() => add.run(day)).toThrow()
})
