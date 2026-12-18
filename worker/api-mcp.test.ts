// Agents: a token instead of a password (migration 0023), and the MCP server at /api/mcp, driven by a real MCP client.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { beforeEach, describe, expect, test } from 'vitest'
import { activity, call, comment, env, newIssue, notifications, rows } from './api-harness'
import { hashToken, newToken } from './auth'
import worker from './index'

let token: string
beforeEach(async () => {
  token = newToken()
  await env.DB.prepare("INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1, ?)")
    .bind(await hashToken(token))
    .run()
})

const fetchAs = (bearer: string) => (url: string | URL | Request, init?: RequestInit) => {
  const request = new Request(url, init)
  request.headers.set('authorization', `Bearer ${bearer}`)
  return worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
}

// query narrows the tools, like ?read_only=true or ?toolsets=all on the URL an agent is given.
async function connect(query = '') {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`https://tack.test/api/mcp${query}`), { fetch: fetchAs(token) }))
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return result.isError ? { error: result.content[0]!.text } : (JSON.parse(result.content[0]!.text) as any)
  }
  return Object.assign(tool, { client })
}

describe('tokens', () => {
  test('a token signs the agent in on every route, a wrong one is refused, and a token is never a password', async () => {
    expect(await (await fetchAs(token)('https://tack.test/api/session')).json()).toMatchObject({ id: 'claude', name: 'Claude' })
    expect((await fetchAs('tack_wrong')('https://tack.test/api/session')).status).toBe(401)
    const login = await call('POST', '/api/login', { email: 'claude@agents.invalid', password: token }, { as: null, ip: '10.0.0.9' })
    expect(login.status).toBe(401)
  })

  test('/api/mcp needs a token or a session', async () => {
    expect((await call('POST', '/api/mcp', {}, { as: null })).status).toBe(401)
  })
})

describe('agent routes', () => {
  test('a person adds an agent, gets its token once, replaces it and revokes it; the agent stays listed', async () => {
    const added = await call('POST', '/api/agents', { name: '  Builder  ' })
    expect(added.status).toBe(201)
    expect(added.body.agent).toMatchObject({ name: 'Builder', connected: true })
    const { id } = added.body.agent
    expect((await fetchAs(added.body.token)('https://tack.test/api/session')).status).toBe(200)

    const replaced = await call('POST', `/api/agents/${id}/token`)
    expect((await fetchAs(added.body.token)('https://tack.test/api/session')).status).toBe(401)
    expect((await fetchAs(replaced.body.token)('https://tack.test/api/session')).status).toBe(200)

    expect((await call('DELETE', `/api/agents/${id}/token`)).status).toBe(204)
    expect((await fetchAs(replaced.body.token)('https://tack.test/api/session')).status).toBe(401)
    const listed = (await call('GET', '/api/agents')).body
    expect(listed.map((agent: { name: string; connected: boolean }) => [agent.name, agent.connected])).toEqual([
      ['Builder', false],
      ['Claude', true],
    ])
  })

  test('a name follows the account rule, only agents get tokens, and agents manage nothing', async () => {
    expect((await call('POST', '/api/agents', { name: ' ' })).status).toBe(400)
    expect((await call('POST', '/api/agents', {})).status).toBe(400)
    expect((await call('POST', '/api/agents/grace/token')).status).toBe(404)
    const asAgent = await fetchAs(token)('https://tack.test/api/agents', { method: 'POST', body: JSON.stringify({ name: 'Sneaky' }) })
    expect(asAgent.status).toBe(403)
  })

  test('members lists people, then agents without their placeholder email', async () => {
    const members = (await call('GET', '/api/members')).body
    expect(members.map((member: any) => [member.name, member.email, member.agent, member.canSignIn])).toEqual([
      ['Ada Lovelace', 'ada@tack.test', false, true],
      ['Alan Turing', 'alan@tack.test', false, false],
      ['Grace Hopper', 'grace@tack.test', false, false],
      ['Claude', null, true, true],
    ])
  })

  test('deleting an account signs it out and unassigns its issues; its comments stay; not yourself, not by token', async () => {
    const issue = await newIssue({ assignee: 'claude' })
    await comment(issue.number, 'From Claude', { as: 'claude' })
    expect((await fetchAs(token)('https://tack.test/api/members/grace', { method: 'DELETE' })).status).toBe(403)
    expect((await call('DELETE', '/api/members/ada')).status).toBe(400)
    expect((await call('DELETE', '/api/members/nobody')).status).toBe(404)

    expect((await call('DELETE', '/api/members/claude')).status).toBe(204)
    expect((await fetchAs(token)('https://tack.test/api/session')).status).toBe(401)
    expect(await rows('SELECT assignee_id FROM issues WHERE number = ?', issue.number)).toEqual([{ assignee_id: null }])
    expect(await rows("SELECT body FROM issue_events WHERE user_id = 'claude' AND kind = 'comment'")).toEqual([{ body: 'From Claude' }])
  })
})

describe('MCP', () => {
  test('the agent creates, changes and comments on issues under its own name, and people are told', async () => {
    const tool = await connect()
    await call('POST', '/api/labels', { name: 'Bug' })
    const created = await tool('create_issue', { title: 'Fix login', labels: ['bug'], assignee: 'ada' })
    expect(created).toMatchObject({ key: 'TCK-1', status: 'todo', priority: 'none', assignee: 'Ada Lovelace', labels: ['Bug'] })

    const updated = await tool('update_issue', { key: 'tck-1', status: 'in-progress', priority: 'high', dueDate: '2026-12-31' })
    expect(updated).toMatchObject({ status: 'in-progress', priority: 'high', dueDate: '2026-12-31' })
    const { id } = await tool('comment', { key: 'TCK-1', body: 'On it, @Ada Lovelace' })

    const events = await activity(1)
    expect(events.map((event) => [event.kind, (event as { userId?: string }).userId])).toEqual([
      ['created', 'claude'],
      ['status', 'claude'],
      ['priority', 'claude'],
      ['due-date', 'claude'],
      ['comment', 'claude'],
    ])
    expect(await notifications(id)).toEqual([{ who: 'ada', reason: 'mention' }])

    const issue = await tool('get_issue', { key: 'TCK-1' })
    expect(issue).toMatchObject({ project: 'TCK', description: '' })
    for (const empty of ['relations', 'subIssues', 'documents', 'pullRequests', 'commits', 'questions']) expect(issue).not.toHaveProperty(empty)
    expect(issue.activity.at(-1)).toMatchObject({ kind: 'comment', by: 'Claude', body: 'On it, @Ada Lovelace' })

    const { activity: left, ...rest } = issue
    expect(left).toHaveLength(5)
    expect(await tool('get_issue', { key: 'TCK-1', activity: false })).toEqual(rest)
  })

  test('ask asks a person, questions and get_issue show the answer, and agents are never asked', async () => {
    const tool = await connect()
    await newIssue()
    const options = [
      { label: 'Approve', reason: 'The law reads right' },
      { label: 'Change', reason: 'Something is off' },
    ]
    const asked = await tool('ask', { key: 'tck-1', question: 'Approve the law?', options, askedOf: 'grace' })
    expect(asked).toEqual({ id: 2, url: 'https://tack.test/issues/tck-1#comment-2' })
    expect(await notifications(asked.id)).toEqual([{ who: 'grace', reason: 'mention' }])
    expect(await tool('ask', { key: 'TCK-1', question: 'Me?', options, askedOf: 'Claude' })).toEqual({
      error: 'Only people can be asked, not agents',
    })

    const open = {
      id: 2,
      issue: 'TCK-1',
      question: 'Approve the law?',
      askedBy: 'Claude',
      askedOf: 'Grace Hopper',
      options,
      blocking: true,
      answer: null,
    }
    expect(await tool('questions', { askedByMe: true })).toEqual([open])
    await call('POST', `/api/issues/1/questions/${asked.id}/answer`, { option: 1 }, { as: 'grace' })
    expect(await tool('questions')).toEqual([])
    const answered = { ...open, answer: { option: 1, label: 'Change', body: 'Change', at: expect.any(String) } }
    expect(await tool('questions', { key: 'TCK-1', includeClosed: true })).toEqual([answered])
    expect((await tool('get_issue', { key: 'TCK-1', activity: false })).questions).toEqual([answered])
  })

  test('list_issues filters, and leaves closed issues out unless asked', async () => {
    const tool = await connect()
    await newIssue({ title: 'Open one', description: 'about the login page', assigneeId: 'claude' })
    await newIssue({ title: 'Closed one', status: 'done' })
    expect((await tool('list_issues')).issues.map((issue: { title: string }) => issue.title)).toEqual(['Open one'])
    expect((await tool('list_issues', { includeClosed: true })).total).toBe(2)
    expect((await tool('list_issues', { assignee: 'me', query: 'LOGIN page' })).total).toBe(1)
    expect((await tool('list_issues', { assignee: 'nobody' })).total).toBe(0)
  })

  test('mistakes come back as tool errors naming what exists', async () => {
    const tool = await connect()
    await newIssue()
    expect(await tool('get_issue', { key: 'TCK-99' })).toEqual({ error: 'No issue TCK-99' })
    expect((await tool('update_issue', { key: 'TCK-1', assignee: 'Bob' })).error).toMatch(/^Nobody matches Bob\. People: .*Ada Lovelace/)
    expect((await tool('create_issue', { title: 'x', labels: ['nope'] })).error).toMatch(/^No label nope/)
    // The route's own checks still apply.
    expect(await tool('update_issue', { key: 'TCK-1' })).toEqual({ error: 'Nothing to update' })
  })

  test('text with "\\n" typed as two characters and no line break is refused; text with real ones may quote it', async () => {
    const tool = await connect()
    await newIssue()
    const slip = await tool('create_issue', { title: 'x', description: 'First line.\\n\\n- a bullet' })
    expect(slip.error).toMatch(/typed as two characters/)
    expect((await tool('update_issue', { key: 'TCK-1', edit: { new: 'one\\ntwo' } })).error).toMatch(/typed as two characters/)
    expect((await tool('comment', { key: 'TCK-1', body: 'Escapes like `\\n` break it.\nSecond line.' })).id).toEqual(expect.any(Number))
  })

  test('relations, sub-issues and the inbox work by key', async () => {
    const tool = await connect()
    await newIssue({ title: 'One' })
    await newIssue({ title: 'Two' })
    await tool('relate', { key: 'TCK-1', type: 'blocked-by', other: 'TCK-2' })
    await tool('update_issue', { key: 'TCK-2', parent: 'TCK-1' })
    const one = await tool('get_issue', { key: 'TCK-1' })
    expect(one.relations).toEqual([{ type: 'blocked-by', key: 'TCK-2', title: 'Two', status: 'todo' }])
    expect(one.subIssues).toEqual([{ key: 'TCK-2', title: 'Two', status: 'todo' }])

    await call('PATCH', '/api/issues/1', { assigneeId: 'claude' })
    await comment(1, 'Can you take this?')
    const inbox = await tool('inbox')
    expect(inbox.map((item: { key: string; reason: string; by: string }) => [item.key, item.reason, item.by])).toEqual([
      ['TCK-1', 'activity', 'Ada Lovelace'],
      ['TCK-1', 'assigned', 'Ada Lovelace'],
    ])
    expect(await tool('inbox')).toHaveLength(2)
    await tool('mark_inbox', { keys: ['TCK-1'], read: true })
    expect(await tool('inbox')).toEqual([])
  })

  test('documents can be listed, read and written', async () => {
    const tool = await connect()
    const { id } = await tool('create_document', { title: 'Plan', content: '# Steps' })
    await tool('update_document', { id, content: '# Steps\n\n1. Ship' })
    expect(await tool('list_documents')).toEqual([expect.objectContaining({ id, title: 'Plan' })])
    expect(await tool('get_document', { id })).toMatchObject({ title: 'Plan', content: '# Steps\n\n1. Ship' })
  })

  test('list_issues filters by due date and by parent', async () => {
    const tool = await connect()
    await newIssue({ title: 'Parent' })
    await newIssue({ title: 'Late', dueDate: '2026-12-01', parentNumber: 1 })
    await newIssue({ title: 'Due today', dueDate: '2026-12-15' })
    const titles = async (args: Record<string, unknown>) => (await tool('list_issues', args)).issues.map((issue: { title: string }) => issue.title)
    expect(await titles({ dueBefore: '2026-12-15' })).toEqual(['Late'])
    expect((await titles({ dueBefore: '2026-12-16' })).sort()).toEqual(['Due today', 'Late'])
    expect(await titles({ parent: 'TCK-1' })).toEqual(['Late'])
    expect((await tool('list_issues', { dueBefore: 'tomorrow' })).error).toMatch(/A day like 2026-12-31/)
  })

  test('labels are created, renamed, recolored and deleted, and issues follow', async () => {
    const tool = await connect('?toolsets=all')
    expect(await tool('create_label', { name: 'Bug', color: 'red' })).toEqual({ name: 'Bug', color: 'red' })
    await tool('create_issue', { title: 'Crash', labels: ['Bug'] })
    expect(await tool('update_label', { name: 'bug', newName: 'Defect', color: 'orange' })).toEqual({ name: 'Defect', color: 'orange' })
    expect((await tool('get_issue', { key: 'TCK-1' })).labels).toEqual(['Defect'])
    expect((await tool('create_label', { name: 'defect' })).error).toBe("There's already a label called defect")
    expect(await tool('delete_label', { name: 'Defect' })).toEqual({ ok: true })
    expect((await call('GET', '/api/issues')).body.labels).toEqual([])
    expect((await tool('delete_label', { name: 'Defect' })).error).toMatch(/^No label Defect/)
  })

  test('addLabels and removeLabels change single labels and keep the rest', async () => {
    const tool = await connect()
    for (const name of ['Bug', 'UI', 'Docs']) await call('POST', '/api/labels', { name })
    await tool('create_issue', { title: 'x', labels: ['Bug', 'UI'] })
    expect((await tool('update_issue', { key: 'TCK-1', addLabels: ['docs', 'Bug'], removeLabels: ['UI'] })).labels).toEqual(['Bug', 'Docs'])
    expect((await tool('update_issue', { key: 'TCK-1', labels: [], addLabels: ['UI'] })).error).toBe(
      'Give labels, or addLabels and removeLabels, not both',
    )
  })

  test('issues link documents by id', async () => {
    const tool = await connect()
    const { id: plan } = await tool('create_document', { title: 'Plan' })
    const { id: notes } = await tool('create_document', { title: 'Notes' })
    await tool('create_issue', { title: 'x', documents: [plan] })
    expect((await tool('get_issue', { key: 'TCK-1' })).documents).toEqual([plan])
    await tool('update_issue', { key: 'TCK-1', documents: [plan, notes] })
    expect((await tool('get_issue', { key: 'TCK-1' })).documents).toEqual([plan, notes])
  })

  test('edit changes one passage of a description or document, or adds a paragraph, and refuses an ambiguous one', async () => {
    const tool = await connect()
    await newIssue({ description: 'Steps: open the app. Then open the menu.' })
    await tool('update_issue', { key: 'TCK-1', edit: { old: 'the app', new: 'Settings' } })
    await tool('update_issue', { key: 'TCK-1', edit: { new: 'It crashes.' } })
    expect((await tool('get_issue', { key: 'TCK-1' })).description).toBe('Steps: open Settings. Then open the menu.\n\nIt crashes.')
    expect((await tool('update_issue', { key: 'TCK-1', edit: { old: 'open', new: 'x' } })).error).toMatch(/occurs more than once/)
    expect((await tool('update_issue', { key: 'TCK-1', edit: { old: 'nowhere', new: 'x' } })).error).toBe("edit.old doesn't occur in the text")
    expect((await tool('update_issue', { key: 'TCK-1', description: 'x', edit: { new: 'y' } })).error).toBe('Give description or edit, not both')

    const { id } = await tool('create_document', { title: 'Plan' })
    await tool('update_document', { id, edit: { new: '# Steps' } })
    await tool('update_document', { id, edit: { old: 'Steps', new: 'Plan' } })
    expect((await tool('get_document', { id })).content).toBe('# Plan')
    expect((await tool('update_document', { id, content: 'x', edit: { new: 'y' } })).error).toBe('Give content or edit, not both')
  })

  test('documents take an icon and color, are read by id and can be deleted', async () => {
    const tool = await connect()
    const { id } = await tool('create_document', { title: 'Plan', icon: 'flag', color: 'green' })
    expect(await tool('get_document', { id })).toMatchObject({ title: 'Plan', icon: 'flag', color: 'green' })
    await tool('update_document', { id, color: null })
    expect((await tool('get_document', { id })).color).toBeUndefined()
    expect(await tool('delete_document', { id })).toEqual({ ok: true })
    expect(await tool('get_document', { id })).toEqual({ error: 'No such document' })
    expect(await tool('delete_document', { id })).toEqual({ error: 'No such document' })
  })

  test('the agent edits and deletes its own comments only, and reacts to anyone’s', async () => {
    const tool = await connect()
    await newIssue()
    const { id } = await tool('comment', { key: 'TCK-1', body: 'First' })
    const theirs = await comment(1, 'From Ada')
    expect(await tool('edit_comment', { key: 'TCK-1', id, body: 'First, edited' })).toEqual({ ok: true })
    expect(await tool('edit_comment', { key: 'TCK-1', id: theirs.id, body: 'Hijacked' })).toEqual({ error: 'No such comment of yours' })

    expect(await tool('react', { key: 'TCK-1', id: theirs.id, emoji: '👍' })).toEqual([{ emoji: '👍', by: 'Claude' }])
    const read = await tool('get_issue', { key: 'TCK-1' })
    expect(read.activity.filter((event: { kind: string }) => event.kind === 'comment')).toMatchObject([
      { id, body: 'First, edited' },
      { id: theirs.id, body: 'From Ada', reactions: [{ emoji: '👍', by: 'Claude' }] },
    ])
    expect(await tool('react', { key: 'TCK-1', id: theirs.id, emoji: '👍' })).toEqual([])
    expect((await tool('react', { key: 'TCK-1', id: theirs.id, emoji: 'yes' })).error).toBe('emoji must be one emoji')

    expect(await tool('delete_comment', { key: 'TCK-1', id: theirs.id })).toEqual({ error: 'No such comment of yours' })
    expect(await tool('delete_comment', { key: 'TCK-1', id })).toEqual({ ok: true })
    expect((await activity(1)).map((event) => event.id)).not.toContain(id)
  })

  test('mark_inbox marks single issues read or unread, and archives them', async () => {
    const tool = await connect()
    await newIssue({ assigneeId: 'claude' })
    await newIssue({ assigneeId: 'claude' })
    await comment(1, 'One')
    await comment(2, 'Two')
    const unread = async () => [...new Set((await tool('inbox')).map((item: { key: string }) => item.key))]
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])
    expect(await tool('mark_inbox', { keys: ['TCK-1'], read: true })).toEqual({ ok: true })
    expect(await unread()).toEqual(['TCK-2'])
    await tool('mark_inbox', { keys: ['tck-1'], read: false })
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])

    await tool('mark_inbox', { keys: ['TCK-2'], archived: true })
    expect(await unread()).toEqual(['TCK-1'])
    expect(
      (await tool('inbox', { all: true })).filter((item: { archived?: boolean }) => item.archived).map((item: { key: string }) => item.key),
    ).toEqual(['TCK-2', 'TCK-2'])
    await tool('mark_inbox', { keys: ['TCK-2'], archived: false, read: false })
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])
    expect((await tool('mark_inbox', { keys: ['TCK-1'] })).error).toBe('Give read, archived or both')
  })

  test('projects are created, renamed and archived by key', async () => {
    const tool = await connect('?toolsets=admin')
    expect(await tool('create_project', { name: 'Website', key: 'web' })).toEqual({ key: 'WEB', name: 'Website' })
    expect((await tool('create_project', { name: 'Again', key: 'WEB' })).error).toMatch(/WEB/)
    expect(await tool('update_project', { key: 'web', name: 'Site' })).toEqual({ key: 'WEB', name: 'Site', archived: false })
    expect(await tool('update_project', { key: 'WEB', archived: true })).toEqual({ key: 'WEB', name: 'Site', archived: true })
    expect((await call('GET', '/api/issues')).body.projects).toContainEqual(expect.objectContaining({ key: 'WEB', name: 'Site', archived: true }))
    expect((await tool('update_project', { key: 'TCK', archived: true })).error).toBe("The last open project can't be archived")
  })

  test('list_pull_requests lists every repository’s, with issue keys, filtered to yours or by state', async () => {
    const tool = await connect()
    await newIssue()
    await env.DB.prepare("UPDATE users SET github_id = 7, github_login = 'claude-bot' WHERE id = 'claude'").run()
    const pr = env.DB.prepare("INSERT INTO pull_requests (repo, number, title, url, state, author, updated_at) VALUES ('o/r', ?, ?, '', ?, ?, ?)")
    await env.DB.batch([
      pr.bind(1, 'Fix TCK-1', 'open', 'claude-bot', '2026-12-02'),
      pr.bind(2, 'Docs', 'merged', 'ada-gh', '2026-12-01'),
      env.DB.prepare("INSERT INTO issue_pull_requests (issue_number, repo, pr_number) VALUES (1, 'o/r', 1)"),
    ])
    const listed = await tool('list_pull_requests')
    expect(listed.total).toBe(2)
    expect(listed.pullRequests[0]).toMatchObject({
      repo: 'o/r',
      number: 1,
      title: 'Fix TCK-1',
      state: 'open',
      author: 'claude-bot',
      issues: ['TCK-1'],
    })
    expect(listed.pullRequests[0]).not.toHaveProperty('authorId')
    expect((await tool('list_pull_requests', { mine: true })).pullRequests.map((pr: { number: number }) => pr.number)).toEqual([1])
    expect((await tool('list_pull_requests', { state: 'merged' })).pullRequests.map((pr: { number: number }) => pr.number)).toEqual([2])
  })

  test('set_my_picture sets and removes only the agent’s own picture, from a checked image', async () => {
    const tool = await connect('?toolsets=all')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64')
    const { picture } = await tool('set_my_picture', { data: png, type: 'png' })
    expect(picture).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/)
    expect(await rows('SELECT id FROM users WHERE avatar_url IS NOT NULL')).toEqual([{ id: 'claude' }])
    expect((await fetchAs(token)(`https://tack.test${picture}`)).headers.get('content-type')).toBe('image/png')

    expect((await tool('set_my_picture', { data: png, type: 'jpeg' })).error).toBe('That image is image/png, not image/jpeg')
    expect((await tool('set_my_picture', { data: png })).error).toBe('type is needed with data')
    expect((await tool('set_my_picture', { data: 'not base64!', type: 'png' })).error).toBe('data must be base64')
    expect((await tool('set_my_picture', { data: Buffer.from('<svg/>').toString('base64'), type: 'png' })).error).toBe(
      'Only PNG, JPEG, GIF and WebP images can be uploaded',
    )
    const large = Buffer.concat([Buffer.from(png, 'base64'), Buffer.alloc(1024 * 1024)]).toString('base64')
    expect((await tool('set_my_picture', { data: large, type: 'png' })).error).toMatch(/^A picture can be up to 1 MB/)

    expect(await tool('set_my_picture', { data: null })).toEqual({ picture: null })
    expect(await rows('SELECT id FROM users WHERE avatar_url IS NOT NULL')).toEqual([])
  })
})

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
  questions: async () => ({ includeClosed: true }),
  edit_comment: async () => ({ key: 'TCK-1', id: (await comment(1, 'Mine', { as: 'claude' })).id, body: 'Edited' }),
  delete_comment: async () => ({ key: 'TCK-1', id: (await comment(1, 'Mine', { as: 'claude' })).id }),
  react: async () => ({ key: 'TCK-1', id: (await comment(1, 'From Ada')).id, emoji: '👍' }),
  relate: async () => ({ key: 'TCK-1', type: 'blocks', other: `TCK-${(await newIssue()).number}` }),
  inbox: async () => ({ all: true }),
  mark_inbox: async () => ({ keys: ['TCK-1'], read: true }),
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
const reads = ['list_issues', 'get_issue', 'questions', 'inbox', 'list_documents', 'get_document', 'list_pull_requests']
const destructive = ['update_issue', 'edit_comment', 'delete_comment', 'update_document', 'delete_document', 'delete_label']
const admin = ['create_label', 'update_label', 'delete_label', 'create_project', 'update_project', 'set_my_picture']
const everything = Object.keys(cases)
const issueTools = everything.filter((name) => !admin.includes(name) && !name.includes('document') && name !== 'list_pull_requests')

// Each mode: the query on the server URL, whether GitHub has sent Tack a pull request, and the tools it must show.
const modes: [string, boolean, string[]][] = [
  ['', true, everything.filter((name) => !admin.includes(name))],
  ['', false, everything.filter((name) => !admin.includes(name) && name !== 'list_pull_requests')],
  ['?read_only=true', true, reads],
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
const snapshot = async () => ({
  issues: await rows('SELECT * FROM issues'),
  events: await rows('SELECT id, body FROM issue_events'),
  documents: await rows('SELECT * FROM documents'),
  labels: await rows('SELECT * FROM labels'),
  projects: await rows('SELECT * FROM projects'),
  users: await rows('SELECT id, avatar_url FROM users'),
  inbox: await rows('SELECT * FROM notifications'),
})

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
      expect([name, description!.length <= 250]).toEqual([name, true])
      expect([name, inputSchema.type, inputSchema.additionalProperties, 'anyOf' in inputSchema, 'oneOf' in inputSchema]).toEqual([
        name,
        'object',
        false,
        false,
        false,
      ])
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

  test('an unknown toolset is refused', async () => {
    const response = await fetchAs(token)('https://tack.test/api/mcp?toolsets=issues,nope', { method: 'POST', body: '{}' })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'No toolset nope. Toolsets: issues, documents, github, admin, all' })
  })

  test('get_issue shows the newest activity of a long issue and counts the rest', async () => {
    const tool = await connect()
    await newIssue()
    for (let index = 0; index < 55; index++) await comment(1, `Comment ${index}`)
    const issue = await tool('get_issue', { key: 'TCK-1' })
    expect(issue.olderActivity).toBe(6)
    expect(issue.activity).toHaveLength(50)
    expect(issue.activity.at(-1)).toMatchObject({ body: 'Comment 54' })
  })
})
