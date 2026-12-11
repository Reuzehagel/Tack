import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { documentColors } from './document-input'
import { labelColors, priorities, statuses } from './issue-input'
import { relationRow, relationTypes } from './relations'

// The schema as D1 builds it: every migration, in order, on an empty SQLite database.
function migrated() {
  const db = new DatabaseSync(':memory:')
  const folder = join(import.meta.dirname, '../migrations')
  for (const file of readdirSync(folder).sort()) db.exec(readFileSync(join(folder, file), 'utf8'))
  return db
}

// Every kind IssueEvent in src/data/activity.ts has. A new kind goes there, here, and in the issue_events CHECK.
const eventKinds = ['created', 'comment', 'status', 'priority', 'assignee', 'labels', 'parent', 'relation']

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
