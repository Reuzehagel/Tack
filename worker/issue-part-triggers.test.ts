// A tab keeps the parts whose version hasn't changed (worker/issue-parts.ts), so a write that changes what GET /api/issues
// says and not the part's version shows people old issues with nothing to tell them. Here every column of every table that
// answer reads is written, and every row deleted and put back, each checked against a full load. worker/api-harness.ts
// checks the same after every call the API tests make.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { expect, test } from 'vitest'
import { d1 } from '../server/platform'
import { type Part, type SentPart, heldParts, mergeParts, partsHeader } from './issue-parts'
import { issueRoutes } from './routes/issues'
import type { Context } from './routes/table'

const inputs = [
  'commits',
  'issue_commits',
  'issue_documents',
  'issue_events',
  'issue_former_keys',
  'issue_labels',
  'issue_relations',
  'issues',
  'projects',
  'users',
]

const folder = join(import.meta.dirname, '../migrations')
const apply = (db: DatabaseSync, files: string[]) => files.forEach((file) => db.exec(readFileSync(join(folder, file), 'utf8')))
const files = readdirSync(folder).sort()
const migrated = () => {
  const db = new DatabaseSync(':memory:')
  apply(db, files)
  return db
}

// Parts 0, 1 and 2, with an agent's in-progress issue in 0 and in 2, one of a person, and an agent's that isn't in progress.
const sample = `
  INSERT INTO users (id, email, name, is_agent) VALUES ('bot', 'b@x', 'Bot', 1), ('bot2', 'b2@x', 'Bot 2', 1), ('ada', 'a@x', 'Ada', 0);
  INSERT INTO projects (id, name, key) VALUES (2, 'Web', 'WEB');
  INSERT INTO labels (name) VALUES ('a'), ('b');
  INSERT INTO documents (id, title, author_id) VALUES (1, 'x', 'ada'), (2, 'y', 'ada');
  INSERT INTO issues (number, title, status, priority, assignee_id, project_id, parent_number, agent_call_at) VALUES
    (1, 'one', 'in-progress', 'none', 'bot', 1, NULL, NULL), (2, 'two', 'todo', 'low', 'bot', 1, 1, '2020'), (99, 'three', 'in-progress', 'none', 'ada', 2, NULL, '2020'),
    (100, 'four', 'done', 'high', NULL, 2, 1, NULL), (200, 'five', 'in-progress', 'none', 'bot2', 2, NULL, '2020');
  INSERT INTO issue_labels VALUES (1, 'a'), (100, 'a'), (200, 'b');
  INSERT INTO issue_documents VALUES (1, 1), (100, 2), (200, 1);
  INSERT INTO issue_former_keys VALUES ('OLD-1', 1), ('OLD-2', 100), ('OLD-3', 200);
  INSERT INTO issue_relations VALUES (100, 1, 'blocks'), (2, 200, 'related'), (1, 2, 'duplicate');
  INSERT INTO issue_events (issue_number, user_id, kind, created_at) VALUES
    (1, 'bot', 'status', '2027'), (1, 'ada', 'status', '2028'), (200, 'bot2', 'status', '2035'), (99, 'ada', 'status', '2027'), (100, 'bot', 'status', '2029');
  INSERT INTO commits (repo, sha, message, url, pushed_at) VALUES ('r', 's1', 'm', 'u', '2030'), ('r', 's2', 'm', 'u', '2031'), ('q', 's1', 'm', 'u', '2032');
  INSERT INTO issue_commits VALUES (1, 'r', 's1'), (100, 'r', 's2'), (200, 'r', 's2');`

type Listed = { number: number }
const list = issueRoutes.find(([method, path]) => method === 'GET' && path === '/api/issues')![2]

// A tab on this database. reads: the SQL its loads ran.
function openTab(db: DatabaseSync) {
  const bindings = d1(db)
  const reads: string[] = []
  // Without a transaction of its own, since each write below runs in one.
  const plain = {
    prepare: (sql: string) => (reads.push(sql), bindings.prepare(sql)),
    batch: async (batch: ReturnType<typeof bindings.prepare>[]) => batch.map((statement) => statement.execute()),
  }
  const load = async (headers: Record<string, string>) => {
    const request = new Request('https://tack.test/api/issues', { headers })
    return (await list({ request, db: plain as unknown as D1Database } as Context)).json() as Promise<{ issues: Listed[]; parts: SentPart<Listed>[] }>
  }
  let kept: Part<Listed>[] = []
  return {
    reads,
    full: async () => (await load({})).issues,
    async refresh() {
      const { parts } = await load({ [partsHeader]: heldParts(kept) })
      kept = mergeParts(kept, parts)
      return { shown: kept.flatMap((part) => part.issues), sent: parts.flatMap((part) => (part.issues ? [part.id] : [])) }
    },
  }
}

test('no write to a table the list reads leaves a tab an old issue', async () => {
  const db = migrated()
  db.exec(sample)
  const tab = openTab(db)
  await tab.refresh()
  const before = JSON.stringify(await tab.full())
  expect((await tab.refresh()).sent).toEqual([])
  // Labels and projects' former keys are listed beside the issues, on every load.
  const read = [...tab.reads.join('\n').matchAll(/(?:FROM|JOIN) (?:stale CROSS JOIN )?(\w+)/g)].map(([, table]) => table!)
  expect(
    [...new Set(read)].filter((table) => !['json_each', 'issue_parts', 'stale', 'labels', 'project_former_keys'].includes(table)).toSorted(),
  ).toEqual(inputs)

  const missed: string[] = []
  let [writes, changed] = [0, 0]
  const check = async (what: string) => {
    writes++
    const now = JSON.stringify(await tab.full())
    if (now !== before) changed++
    if (JSON.stringify((await tab.refresh()).shown) !== now) missed.push(what)
  }
  // Each write alone: undone before the next, with a version of its own, as a restored database would have.
  const write = async (sql: string, values: SQLInputValue[], then?: () => Promise<void>) => {
    db.exec('BEGIN')
    try {
      db.prepare(sql).run(...values)
    } catch {
      return db.exec('ROLLBACK')
    }
    await check(`${sql} ${JSON.stringify(values)}`)
    await then?.()
    db.exec('ROLLBACK')
    await tab.refresh()
  }
  for (const table of inputs) {
    const rows = db.prepare(`SELECT rowid AS at, * FROM ${table}`).all() as Record<string, SQLInputValue>[]
    const columns = Object.keys(rows[0]!).filter((column) => column !== 'at')
    // Off, so an issue's number can change under its labels, as while a migration rebuilds the table.
    db.exec('PRAGMA foreign_keys = OFF')
    for (const row of rows) {
      for (const column of columns) {
        const others = [...new Set(rows.map((other) => other[column]!)), null, '2040-01-01', 0, 1, 2, 150, 'in-progress', 'todo']
        for (const value of new Set(others)) {
          if (value !== row[column]) await write(`UPDATE OR IGNORE ${table} SET ${column} = ? WHERE rowid = ?`, [value, row.at!])
        }
      }
    }
    db.exec('PRAGMA foreign_keys = ON')
    for (const row of rows) {
      const values = columns.map((column) => row[column]!)
      const into = `INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
      await write(`DELETE FROM ${table} WHERE rowid = ?`, [row.at!], async () => {
        db.prepare(`INSERT OR IGNORE ${into}`).run(...values)
        await check(`put back in ${table} ${JSON.stringify(values)}`)
      })
    }
  }
  for (const sql of [
    // A key taken from another issue, as a project's key change does it.
    "INSERT OR REPLACE INTO issue_former_keys VALUES ('OLD-1', 200)",
    // The foreign key takes the label off its issues.
    "DELETE FROM labels WHERE name = 'a'",
    'DELETE FROM issues',
  ])
    await write(sql, [])
  expect(missed).toEqual([])
  // Enough of the writes changed the answer for this to mean something.
  expect(changed).toBeGreaterThan(200)
  expect(writes).toBeGreaterThan(changed)
}, 60_000)

// Rebuilding a table drops its triggers (docs/data/schema-changes.md).
test('every table the list reads has its part triggers', () => {
  const triggers = migrated().prepare("SELECT tbl_name || ' ' || name AS name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'part_%'").all()
  const expected = inputs.flatMap((table) => ['insert', 'update', 'delete'].map((event) => `${table} part_${table}_${event}`))
  expect(triggers.map(({ name }) => name).toSorted()).toEqual([...expected, 'issue_former_keys part_issue_former_keys_replace'].toSorted())
})

test('the migration gives the issues already there their parts, each with its own version', async () => {
  const db = new DatabaseSync(':memory:')
  const at = files.findIndex((file) => file.startsWith('0044_'))
  apply(db, files.slice(0, at))
  db.exec(sample)
  apply(db, files.slice(at))
  const parts = db.prepare('SELECT id, version FROM issue_parts ORDER BY id').all()
  expect(parts.map(({ id }) => id)).toEqual([0, 1, 2])
  expect(new Set(parts.map(({ version }) => version)).size).toBe(3)
  const tab = openTab(db)
  expect((await tab.refresh()).shown).toEqual(await tab.full())
})

test('a comment on an issue whose answer it does not change sends nothing', async () => {
  const db = migrated()
  db.exec(sample)
  const tab = openTab(db)
  await tab.refresh()
  db.exec("INSERT INTO issue_events (issue_number, user_id, kind, body) VALUES (99, 'ada', 'comment', 'hi'), (1, 'ada', 'comment', 'hi')")
  expect((await tab.refresh()).sent).toEqual([])
  db.exec("INSERT INTO issue_events (issue_number, user_id, kind, body) VALUES (1, 'bot', 'comment', 'hi')")
  expect((await tab.refresh()).sent).toEqual([0])
})
