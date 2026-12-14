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

async function connect() {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL('https://tack.test/api/mcp'), { fetch: fetchAs(token) }))
  return async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return result.isError ? { error: result.content[0]!.text } : (JSON.parse(result.content[0]!.text) as any)
  }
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
    expect(issue).toMatchObject({ project: 'TCK', description: '', relations: [], subIssues: [], pullRequests: [], commits: [] })
    expect(issue.activity.at(-1)).toMatchObject({ kind: 'comment', by: 'Claude', body: 'On it, @Ada Lovelace' })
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
    const inbox = await tool('inbox', { markRead: true })
    expect(inbox.map((item: { key: string; reason: string; by: string }) => [item.key, item.reason, item.by])).toEqual([
      ['TCK-1', 'activity', 'Ada Lovelace'],
      ['TCK-1', 'assigned', 'Ada Lovelace'],
    ])
    expect(await tool('inbox')).toEqual([])
  })

  test('documents can be listed, read and written', async () => {
    const tool = await connect()
    const { id } = await tool('write_document', { title: 'Plan', content: '# Steps' })
    await tool('write_document', { id, content: '# Steps\n\n1. Ship' })
    expect(await tool('list_documents')).toEqual([expect.objectContaining({ id, title: 'Plan' })])
    expect(await tool('get_document', { id })).toMatchObject({ title: 'Plan', content: '# Steps\n\n1. Ship' })
  })
})
