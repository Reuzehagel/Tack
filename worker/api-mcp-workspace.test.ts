// The MCP server's other tools, driven by a real MCP client: documents, labels, projects, pull requests and the agent's picture.
import { describe, expect, test } from 'vitest'
import { call, env, newIssue, rows } from './api-harness'
import { connect, fetchAs, token } from './api-mcp-client'

describe('MCP', () => {
  test('documents can be listed, read and written', async () => {
    const tool = await connect()
    const { id } = await tool('create_document', { title: 'Plan', content: '# Steps' })
    await tool('update_document', { id, content: '# Steps\n\n1. Ship' })
    expect(await tool('list_documents')).toEqual([expect.objectContaining({ id, title: 'Plan' })])
    expect(await tool('get_document', { id })).toMatchObject({ title: 'Plan', content: '# Steps\n\n1. Ship' })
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

  test('issues link documents by id', async () => {
    const tool = await connect()
    const { id: plan } = await tool('create_document', { title: 'Plan' })
    const { id: notes } = await tool('create_document', { title: 'Notes' })
    await tool('create_issue', { title: 'x', documents: [plan] })
    expect((await tool('get_issue', { key: 'TCK-1' })).documents).toEqual([plan])
    await tool('update_issue', { key: 'TCK-1', documents: [plan, notes] })
    expect((await tool('get_issue', { key: 'TCK-1' })).documents).toEqual([plan, notes])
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
    expect((await tool('list_pull_requests')).pullRequests.map((pr: { number: number }) => pr.number)).toEqual([1])
    const listed = await tool('list_pull_requests', { state: 'all' })
    expect(listed.total).toBe(2)
    expect(listed.pullRequests[0]).toMatchObject({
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

  test('a long document is read whole in parts, each valid JSON (TCK-218)', async () => {
    const tool = await connect()
    const content = '"😀"\n'.repeat(20_000)
    const { id } = (await call('POST', '/api/documents', { title: 'Long', content })).body
    let read = ''
    let parts = 0
    for (let offset: number | undefined = 0; offset !== undefined; parts++) {
      const part: { content: string; nextOffset?: number } = await tool('get_document', { id, offset })
      expect(part.content).toBe(part.content.toWellFormed())
      expect(JSON.stringify(part).length).toBeLessThanOrEqual(80_000)
      read += part.content
      offset = part.nextOffset
    }
    expect(read).toBe(content)
    expect(parts).toBe(3)
    expect((await tool('get_document', { id, offset: 1_000_000 })).content).toBe('')
  })
})
