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
