// Queries that must find their rows by an index, however large the Tack: SQLite's plan for each, as the routes send it.
import { expect, test, vi } from 'vitest'
import { call, env, newIssue, rows } from './api-harness'
import { connect } from './api-mcp-client'

const planOf = async (sql: string, ...params: unknown[]) =>
  (await rows(`EXPLAIN QUERY PLAN ${sql}`, ...params)).map((row) => (row as { detail: string }).detail)

// The one statement starting with these words that the work sends the database.
async function sent(start: string, work: () => Promise<unknown>) {
  const prepare = vi.spyOn(env.DB, 'prepare')
  try {
    await work()
    const found = prepare.mock.calls.map(([sql]) => sql).filter((sql) => sql.startsWith(start))
    expect(found).toHaveLength(1)
    return found[0]!
  } finally {
    prepare.mockRestore()
  }
}

const storePullRequests = (list: { repo: string; number: number; at: string }[]) =>
  env.DB.prepare(
    `INSERT INTO pull_requests (repo, number, title, url, state, author, updated_at)
     SELECT value ->> 'repo', value ->> 'number', 't', 'u', 'open', 'dev', value ->> 'at' FROM json_each(?) ORDER BY key`,
  )
    .bind(JSON.stringify(list))
    .run()
const reviews = async () => (await call('GET', '/api/pull-requests')).body.map((pr: { repo: string; number: number }) => `${pr.repo}#${pr.number}`)

test('Reviews picks its pull requests before it reads their checks and reviews', async () => {
  const plan = await planOf(await sent('SELECT pr.repo', reviews))
  expect(plan[0]).toBe('SEARCH pr USING INTEGER PRIMARY KEY (rowid=?)')
})

test('Reviews lists the 300 pull requests changed last; those that tie on time and number stay in the order they were stored', async () => {
  const [old, now] = ['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z']
  const newest = Array.from({ length: 298 }, (_, index) => ({ repo: 'o/new', number: index + 1, at: now }))
  // Three tie for the last two places.
  await storePullRequests([...['o/b', 'o/a', 'o/c'].map((repo) => ({ repo, number: 9, at: old })), { repo: 'o/a', number: 8, at: old }, ...newest])
  expect(await reviews()).toEqual([...newest.map(({ number }) => `o/new#${number}`).reverse(), 'o/b#9', 'o/a#9'])
})

test("a tool call that names an issue finds it by key, not among the caller's issues", async () => {
  const mine = await newIssue({ assigneeId: 'claude' })
  const other = await newIssue({ assigneeId: 'claude' })
  const tool = await connect()
  const sql = await sent('UPDATE issues SET agent_call_at', () => tool('get_issue', { key: mine.key }))
  expect((await planOf(sql, 'claude', mine.key))[0]).toBe('SEARCH issues USING INTEGER PRIMARY KEY (rowid=?)')

  // By a former key too, and only the issue it names.
  await call('PATCH', '/api/projects/1', { key: 'NEW' })
  await tool('get_issue', { key: ` ${other.key.toLowerCase()} ` })
  await env.DB.prepare('UPDATE issues SET agent_call_at = NULL WHERE number = ?').bind(mine.number).run()
  await tool('get_issue', { key: `${other.key}x` })
  expect(await rows('SELECT number, agent_call_at IS NOT NULL AS stamped FROM issues ORDER BY number')).toEqual([
    { number: mine.number, stamped: 0 },
    { number: other.number, stamped: 1 },
  ])
})
