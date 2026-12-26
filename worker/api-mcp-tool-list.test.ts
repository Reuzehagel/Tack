// Which tools the MCP server shows for each query, and that every one of them works and checks its arguments.
import { describe, expect, test } from 'vitest'
import { call, comment, env, newIssue } from './api-harness'
import { connect, fetchAs, token } from './api-mcp-client'

// Every tool the server can advertise, with arguments that work against a fresh workspace holding TCK-1 and a pull
// request. A tool missing here fails the coverage test, so a new one comes with its call.
const cases: Record<string, () => Promise<Record<string, unknown>>> = {
  list_issues: async () => ({ query: 'issue' }),
  get_issue: async () => ({ key: 'TCK-1' }),
  create_issue: async () => ({ title: 'New' }),
  update_issue: async () => ({ key: 'TCK-1', priority: 'high' }),
  comment: async () => ({ key: 'TCK-1', body: 'Hi' }),
  ask: async () => ({
    key: 'TCK-1',
    question: 'Which?',
    options: [
      { label: 'A', reason: 'a' },
      { label: 'B', reason: 'b' },
    ],
    askedOf: 'Grace',
  }),
  record_answer: async () => {
    const options = [
      { label: 'A', reason: 'a' },
      { label: 'B', reason: 'b' },
    ]
    const asked = await call('POST', '/api/issues/1/questions', { body: 'Which?', options, askedOf: 'grace' }, { as: 'claude' })
    return { key: 'TCK-1', question: asked.body.id, option: 'B' }
  },
  questions: async () => ({ includeClosed: true }),
  edit_comment: async () => ({ key: 'TCK-1', id: (await comment(1, 'Mine', { as: 'claude' })).id, body: 'Edited' }),
  delete_comment: async () => ({ key: 'TCK-1', id: (await comment(1, 'Mine', { as: 'claude' })).id }),
  react: async () => ({ key: 'TCK-1', id: (await comment(1, 'From Ada')).id, emoji: '👍' }),
  relate: async () => ({ key: 'TCK-1', type: 'blocks', other: `TCK-${(await newIssue()).number}` }),
  inbox: async () => ({ all: true }),
  mark_inbox: async () => ({ keys: ['TCK-1'], read: true }),
  wait: async () => ({ seconds: 0 }),
  list_documents: async () => ({}),
  get_document: async () => ({ id: (await call('POST', '/api/documents', { title: 'Plan' })).body.id }),
  create_document: async () => ({ title: 'Plan' }),
  update_document: async () => ({ id: (await call('POST', '/api/documents', { title: 'Plan' })).body.id, edit: { new: 'More' } }),
  delete_document: async () => ({ id: (await call('POST', '/api/documents', { title: 'Plan' })).body.id }),
  list_pull_requests: async () => ({ state: 'open' }),
  create_label: async () => ({ name: `New ${Math.random()}` }),
  update_label: async () => ({ name: (await call('POST', '/api/labels', { name: `Old ${Math.random()}` })).body.name, color: 'red' }),
  delete_label: async () => ({ name: (await call('POST', '/api/labels', { name: `Gone ${Math.random()}` })).body.name }),
  create_project: async () => ({ name: 'Website', key: 'WEB' }),
  update_project: async () => ({ key: 'TCK', name: 'Tack' }),
  set_my_picture: async () => ({ data: null }),
}
const reads = ['list_issues', 'get_issue', 'questions', 'inbox', 'wait', 'list_documents', 'get_document', 'list_pull_requests']
const destructive = ['update_issue', 'edit_comment', 'delete_comment', 'update_document', 'delete_document', 'delete_label']
const admin = ['create_label', 'update_label', 'delete_label', 'create_project', 'update_project', 'set_my_picture']
const everything = Object.keys(cases)
const issueTools = everything.filter((name) => !admin.includes(name) && !name.includes('document') && name !== 'list_pull_requests')

// Each mode: the query on the server URL, whether GitHub has sent Tack a pull request, and the tools it must show.
const modes: [string, boolean, string[]][] = [
  ['', true, everything.filter((name) => !admin.includes(name))],
  ['', false, everything.filter((name) => !admin.includes(name) && name !== 'list_pull_requests')],
  ['?read_only=true', true, reads],
  ['?read_only=1', true, reads],
  ['?read_only=false&toolsets=all', true, everything],
  ['?toolsets=all', true, everything],
  ['?toolsets=admin', true, admin],
  ['?toolsets=documents&read_only=true', true, ['list_documents', 'get_document']],
  ['?toolsets=issues,github', false, issueTools],
]

async function workspaceWith(github: boolean) {
  await newIssue()
  if (github)
    await env.DB.prepare(
      "INSERT INTO pull_requests (repo, number, title, url, state, author, updated_at) VALUES ('o/r', 1, 'Fix', '', 'open', 'x', '2026-12-01')",
    ).run()
}

// What a tool call could change, to show that a refused call changed nothing.
// One batch, so it's one round trip to workerd: this test takes it twice for each of 27 tools.
const snapshot = async () =>
  (
    await env.DB.batch(
      [
        'SELECT * FROM issues',
        'SELECT id, body FROM issue_events',
        'SELECT * FROM documents',
        'SELECT * FROM labels',
        'SELECT * FROM projects',
        'SELECT id, avatar_url FROM users',
        'SELECT * FROM notifications',
      ].map((sql) => env.DB.prepare(sql)),
    )
  ).map(({ results }) => results)

// A tracker with a year behind it: 100 issues with long descriptions, an Inbox of long comments, and merged pull requests
// and commits with long messages.
async function busyWorkspace() {
  await workspaceWith(true)
  const long = "printf('%.*c', 2000, 'x')"
  const upTo = (count: number) => `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})`
  await env.DB.batch(
    [
      `${upTo(100)} INSERT INTO issues (title, description, status, priority, project_id) SELECT 'Issue ' || i, ${long}, 'todo', 'none', 1 FROM n`,
      "UPDATE issues SET assignee_id = 'claude' WHERE number = 2",
      `${upTo(30)} INSERT INTO issue_events (issue_number, user_id, kind, body) SELECT 2, 'ada', 'comment', ${long} FROM n`,
      `${upTo(100)} INSERT INTO pull_requests (repo, number, title, url, state, author) SELECT 'o/r', i + 1, 'Pull request ' || i, 'https://github.com/o/r/pull/' || i, 'merged', 'x' FROM n`,
      `${upTo(20)} INSERT INTO commits (repo, sha, message, url) SELECT 'o/r', 'abcdef' || i, 'Fix' || char(10) || ${long}, 'u' FROM n`,
      'INSERT INTO issue_commits (issue_number, repo, sha) SELECT 1, repo, sha FROM commits',
    ].map((sql) => env.DB.prepare(sql)),
  )
}

// A database that adds up the characters it hands back.
function metered(db: D1Database) {
  let read = 0
  const count = <T>(result: T) => ((read += JSON.stringify(result)?.length ?? 0), result)
  const raw = new WeakMap<object, D1PreparedStatement>()
  const meter = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = {
      bind: (...values: unknown[]) => meter(statement.bind(...values)),
      first: async (column?: string) => count(await statement.first(column!)),
      run: async () => count(await statement.run()),
      all: async () => count(await statement.all()),
    } as unknown as D1PreparedStatement
    raw.set(wrapped, statement)
    return wrapped
  }
  return {
    db: {
      prepare: (sql: string) => meter(db.prepare(sql)),
      batch: async (list: D1PreparedStatement[]) => count(await db.batch(list.map((statement) => raw.get(statement)!))),
    } as D1Database,
    take: () => [read, (read = 0)][0]!,
  }
}

describe('tool list', () => {
  test.each(modes)('"%s" with GitHub %s shows exactly its tools, each covered and working end to end', async (query, github, expected) => {
    await workspaceWith(github)
    const tool = await connect(query)
    const names = (await tool.client.listTools()).tools.map((listed) => listed.name)
    expect(names.filter((name) => !cases[name])).toEqual([])
    expect(names.sort()).toEqual([...expected].sort())
    for (const name of names) expect([name, await tool(name, await cases[name]!())]).not.toEqual([name, { error: expect.anything() }])
    for (const hidden of everything.filter((name) => !expected.includes(name)).slice(0, 3))
      expect((await tool(hidden, await cases[hidden]!())).error).toMatch(/not found/)
  })

  test.each(modes)('"%s" with GitHub %s: the instructions name only the tools shown', async (query, github, expected) => {
    await workspaceWith(github)
    const instructions = (await connect(query)).client.getInstructions()!
    expect(instructions).toMatch(/^Tack is an issue tracker/)
    expect(instructions).toMatch(/You are Claude\. Projects: TCK \(.*\)\. Labels: none\. People: .*Ada Lovelace/)
    const named = everything.filter((name) => !expected.includes(name) && new RegExp(String.raw`\b${name}\b`).test(instructions))
    expect(named).toEqual([])
  })

  test('every tool is annotated, strict, flat and briefly described, and all of them fit in 6k tokens', async () => {
    await workspaceWith(true)
    const { tools } = await (await connect('?toolsets=all')).client.listTools()
    expect(JSON.stringify(tools).length / 4).toBeLessThan(6000)
    for (const { name, description, inputSchema, annotations } of tools) {
      expect([name, annotations]).toEqual([
        name,
        { readOnlyHint: reads.includes(name), destructiveHint: destructive.includes(name), openWorldHint: false },
      ])
      expect(description!.length, `${name}'s description length`).toBeLessThanOrEqual(250)
      expect([name, inputSchema.type, inputSchema.additionalProperties, 'anyOf' in inputSchema, 'oneOf' in inputSchema]).toEqual([
        name,
        'object',
        false,
        false,
        false,
      ])
    }
  })

  // Every issue's description alone is 200,000 characters here. Raise a budget only for a tool that has to read or say more.
  test('on a busy tracker no tool reads every issue, and every answer stays short', async () => {
    await busyWorkspace()
    const tool = await connect('?toolsets=all')
    const { DB } = env
    const { db, take } = metered(DB)
    const over: [string, string, number][] = []
    for (const name of everything) {
      const args = await cases[name]!()
      take()
      env.DB = db
      const answer = await tool(name, args).finally(() => (env.DB = DB))
      expect([name, answer]).not.toEqual([name, { error: expect.anything() }])
      const [read, said] = [take(), JSON.stringify(answer).length]
      if (read > 100_000) over.push([name, 'read', read])
      if (said > 25_000) over.push([name, 'answered', said])
    }
    expect(over).toEqual([])
  })

  test('list_issues hands back only the issues it answers, however many match', async () => {
    await busyWorkspace()
    const tool = await connect()
    const { DB } = env
    const { db, take } = metered(DB)
    for (const args of [{ limit: 1 }, { limit: 1, includeClosed: true }, { limit: 1, query: 'issue' }]) {
      take()
      env.DB = db
      const answer = await tool('list_issues', args).finally(() => (env.DB = DB))
      expect(answer).toMatchObject({ total: 101, issues: [{ status: 'todo' }] })
      expect(take(), JSON.stringify(args)).toBeLessThan(3000)
    }
  })

  test('an unknown argument fails every tool before anything changes', async () => {
    await workspaceWith(true)
    const tool = await connect('?toolsets=all')
    for (const name of everything) {
      const args = await cases[name]!()
      const before = await snapshot()
      expect([name, (await tool(name, { ...args, bogus: 1 })).error]).toEqual([
        name,
        expect.stringMatching(/Input validation error: .*Unrecognized key: "bogus"/),
      ])
      expect(await snapshot()).toEqual(before)
    }
    expect((await tool('update_document', { id: 1, edit: { new: 'x', bogus: 1 } })).error).toMatch(
      /Input validation error: .*Unrecognized key: "bogus"/,
    )
  })

  test('a read_only that is neither true nor false is refused rather than read as false (TCK-228)', async () => {
    const response = await fetchAs(token)('https://tack.test/api/mcp?read_only=yes', { method: 'POST', body: '{}' })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'read_only must be true or false' })
  })

  test('an unknown toolset is refused', async () => {
    const response = await fetchAs(token)('https://tack.test/api/mcp?toolsets=issues,nope', { method: 'POST', body: '{}' })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'No toolset nope. Toolsets: issues, documents, github, admin, all' })
  })
})
