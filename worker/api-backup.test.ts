// Export and import (worker/routes/backup.ts): a Tack exported and imported into an empty one comes back the same.
import { describe, expect, test } from 'vitest'
import { call, comment, cookieFrom, env, newIssue, notifications, rows, signedIn } from './api-harness'
import worker from './index'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

async function upload() {
  const request = new Request('https://tack.test/api/uploads', { method: 'POST', headers: { cookie: await signedIn('ada') }, body: png })
  return ((await (await worker.fetch(request as never, env)).json()) as { url: string }).url
}

// What a fresh install holds beside the person importing: migration 0013's first project.
async function emptyTack() {
  for (const table of ['issues', 'issue_events', 'issue_labels', 'labels', 'documents', 'issue_documents', 'uploads', 'projects', 'notifications']) {
    await rows(`DELETE FROM ${table}`)
  }
  await rows('DELETE FROM users WHERE id <> ?', 'ada')
  await rows("INSERT INTO projects (id, name, key) VALUES (1, 'Tack', 'TCK')")
}

describe('export and import', () => {
  test('an export imported into an empty Tack gives the same export back, and you stay signed in', async () => {
    const image = await upload()
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await call('POST', '/api/labels', { name: 'Bug' })
    const first = await newIssue({ description: `See ![shot](${image})`, labels: ['Bug'], assigneeId: 'grace' })
    const second = await newIssue({ projectId: 2, status: 'done' })
    await call('PUT', `/api/issues/${first.number}/relations/${second.number}`, { type: 'blocks' })
    await comment(first.number, 'Over to @Grace Hopper')
    await call('POST', '/api/documents', { title: 'Plan', content: 'Steps' })
    await rows("UPDATE issues SET completed_at = '2026-01-02T03:04:05.000Z' WHERE number = ?", second.number)

    const exported = await call('GET', '/api/export')
    expect(exported.status).toBe(200)
    expect(exported.headers.get('content-disposition')).toMatch(/^attachment; filename="tack-\d{4}-\d{2}-\d{2}\.json"$/)
    expect(exported.body.tables.users.find((user: { id: string }) => user.id === 'ada')).not.toHaveProperty('password_hash')
    expect(exported.body.uploads).toHaveLength(1)

    await emptyTack()
    await env.UPLOADS.delete(image.split('/').pop()!)
    const imported = await call('POST', '/api/import', exported.body)
    expect(imported).toMatchObject({ status: 200, body: { imported: { issues: 2, documents: 1, people: 3, images: 1 } } })
    expect(await notifications()).toEqual([])

    const again = await call('GET', '/api/export', undefined, { cookie: cookieFrom(imported) })
    // Your row was here before the rest, so people come in another order.
    const byId = (file: { tables: { users: { id: string }[] } }) => ({
      ...file,
      exportedAt: '',
      tables: { ...file.tables, users: file.tables.users.toSorted((a, b) => a.id.localeCompare(b.id)) },
    })
    expect(byId(again.body)).toEqual(byId(exported.body))
    const served = await worker.fetch(new Request(`https://tack.test${image}`, { headers: { cookie: await signedIn('ada') } }) as never, env)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)
    // Numbering carries on where the export left off.
    expect((await newIssue()).key).toBe('TCK-2')
  })

  test('importing keeps what the file leaves out about you: your admin role, password and email choices', async () => {
    await rows("UPDATE users SET is_admin = 1, email_settings = '{}' WHERE id = 'ada'")
    const local = () => rows("SELECT is_admin, email_settings, password_hash, session_version FROM users WHERE email = 'ada@tack.test'")
    const before = await local()
    expect(before).toHaveLength(1)
    const file = (await call('GET', '/api/export')).body
    await emptyTack()
    expect((await call('POST', '/api/import', file)).status).toBe(200)
    expect(await local()).toEqual(before)
  })

  test('import refuses a Tack that has issues, and a file that is not a Tack export', async () => {
    const exported = (await call('GET', '/api/export')).body
    await newIssue()
    expect((await call('POST', '/api/import', exported)).status).toBe(409)
    await emptyTack()
    expect((await call('POST', '/api/import', { tables: {} })).status).toBe(400)
    expect(await call('POST', '/api/import', { tack: 1, tables: { secrets: [] } })).toMatchObject({ status: 400 })
    expect(
      await call('POST', '/api/import', { tack: 1, tables: { users: [{ id: 'x', email: 'x@y', name: 'X', password_hash: 'h' }] } }),
    ).toMatchObject({
      status: 400,
      body: { error: "users has a column this Tack doesn't: password_hash. Update Tack and import again." },
    })
    const traversal = { tack: 1, tables: { uploads: [{ id: '../x', uploaded_by: 'ada' }] }, uploads: [{ id: '../x', data: 'AA==' }] }
    expect(await call('POST', '/api/import', traversal)).toMatchObject({ status: 400, body: { error: 'An image in the file is damaged' } })
    expect(await rows('SELECT key FROM projects')).toEqual([{ key: 'TCK' }])
  })

  test('import never makes an agent a person or a person an agent, and needs an open project (TCK-250, TCK-265)', async () => {
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    const file = (user: object, project: object = {}) => ({
      tack: 1,
      tables: { users: [user], projects: [{ id: 5, name: 'New', key: 'NEW', ...project }] },
    })
    const claude = { id: 'claude', email: 'claude@agents.invalid', name: 'Claude', is_agent: 0 }
    expect((await call('POST', '/api/import', file(claude), { as: 'claude' })).status).toBe(200)
    expect((await call('POST', '/api/import', file({ id: 'ada', email: 'ada@tack.test', name: 'Ada', is_agent: 1 }))).status).toBe(200)
    expect(await rows("SELECT id, is_agent AS agent FROM users WHERE id IN ('ada', 'claude') ORDER BY id")).toEqual([
      { id: 'ada', agent: 0 },
      { id: 'claude', agent: 1 },
    ])
    const closed = { status: 400, body: { error: 'The file has no open project' } }
    expect(await call('POST', '/api/import', { tack: 1, tables: {} })).toMatchObject(closed)
    expect(await call('POST', '/api/import', file({ id: 'x', email: 'x@y', name: 'X' }, { archived: 1 }))).toMatchObject(closed)
    expect(await rows('SELECT key FROM projects')).toEqual([{ key: 'NEW' }])
  })

  test('a damaged file is refused in plain words, not the database’s (TCK-267)', async () => {
    const project = { id: 5, name: 'New', key: 'NEW' }
    const answer = await call('POST', '/api/import', { tack: 1, tables: { projects: [project, project] } })
    expect(answer).toMatchObject({ status: 400, body: { error: expect.stringMatching(/damaged/) } })
    expect(answer.body.error).not.toMatch(/D1|SQL|constraint/i)
    expect(await rows('SELECT key FROM projects')).toEqual([{ key: 'TCK' }])
  })
})
