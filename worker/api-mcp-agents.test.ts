// Agents: a token instead of a password (migration 0023), and the routes people manage them with.
import { describe, expect, test } from 'vitest'
import { call, comment, env, newIssue, rows } from './api-harness'
import { connect, fetchAs, token } from './api-mcp-client'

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
    const issue = await newIssue({ assigneeId: 'claude' })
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

describe('last heard from (TCK-147)', () => {
  const heardAt = async (number: number) =>
    (await call('GET', '/api/issues')).body.issues.find((issue: { number: number }) => issue.number === number).heardAt as string | null
  const stamps = async () => (await rows('SELECT agent_call_at AS at FROM issues ORDER BY number')).map((row) => row.at)

  test("an in-progress issue's agent was heard from at the newest of its call naming the issue, its event and a commit", async () => {
    const mine = await newIssue({ status: 'in-progress', assigneeId: 'claude' })
    const other = await newIssue({ status: 'in-progress', assigneeId: 'grace' })
    expect(await heardAt(mine.number)).toBeNull()

    const tool = await connect()
    await tool('get_issue', { key: mine.key.toLowerCase() })
    await tool('get_issue', { key: other.key })
    const [called, untouched] = await stamps()
    expect([typeof called, untouched]).toEqual(['string', null])
    expect(await heardAt(mine.number)).toBe(called)
    expect(await heardAt(other.number)).toBeNull()
    expect(await rows("SELECT last_call_at IS NOT NULL AS seen FROM users WHERE id IN ('claude', 'ada') ORDER BY id")).toEqual([
      { seen: 0 },
      { seen: 1 },
    ])

    expect((await call('GET', '/api/agents')).body[0].lastCallAt).toEqual(expect.any(String))

    // At most once a minute.
    await env.DB.prepare("UPDATE issues SET agent_call_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 seconds')").run()
    const recent = (await stamps())[0]
    await tool('list_issues', {})
    await tool('get_issue', { key: mine.key })
    expect((await stamps())[0]).toBe(recent)
    await env.DB.prepare("UPDATE issues SET agent_call_at = '2026-01-01T00:00:00.000Z'").run()
    await tool('get_issue', { key: mine.key })
    expect((await stamps())[0]! > '2026-01-01T00:00:00.000Z').toBe(true)

    await comment(mine.number, 'Later', { as: 'claude' })
    await env.DB.prepare("UPDATE issue_events SET created_at = '2099-01-01T00:00:00.000Z' WHERE user_id = 'claude'").run()
    expect(await heardAt(mine.number)).toBe('2099-01-01T00:00:00.000Z')
    await env.DB.batch([
      env.DB.prepare("INSERT INTO commits (repo, sha, message, url, pushed_at) VALUES ('o/r', 'abc', 'm', 'u', '2099-02-01T00:00:00.000Z')"),
      env.DB.prepare("INSERT INTO issue_commits (issue_number, repo, sha) VALUES (?, 'o/r', 'abc')").bind(mine.number),
    ])
    expect(await heardAt(mine.number)).toBe('2099-02-01T00:00:00.000Z')

    await call('PATCH', `/api/issues/${mine.number}`, { status: 'in-review' })
    expect(await heardAt(mine.number)).toBeNull()
  })
})
