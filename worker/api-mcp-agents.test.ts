// Agents: a token instead of a password (migration 0023), and the routes people manage them with.
import { describe, expect, test } from 'vitest'
import { call, comment, newIssue, rows } from './api-harness'
import { fetchAs, token } from './api-mcp-client'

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
