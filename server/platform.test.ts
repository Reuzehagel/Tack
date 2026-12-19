import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { hashPassword } from '../worker/auth'
import worker from '../worker/index'
import { bucket, d1, kv, limiter, migrate } from './platform'

const migrations = join(import.meta.dirname, '../migrations')
const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

test('migrations apply once each', () => {
  const db = new DatabaseSync(':memory:')
  expect(migrate(db, migrations)).toEqual(readdirSync(migrations).sort())
  expect(migrate(db, migrations)).toEqual([])
})

test('the Worker signs in, makes an issue and stores an upload on the Node bindings', async () => {
  const db = new DatabaseSync(':memory:')
  migrate(db, migrations)
  const folder = mkdtempSync(join(tmpdir(), 'tack-uploads-'))
  const env = {
    DB: d1(db),
    UPLOADS: bucket(folder),
    LOGIN_LIMIT: limiter({ limit: 5, period: 60 }),
    SESSION_SECRET: 'secret',
    GITHUB_WEBHOOK_SECRET: '',
    DEV_AUTO_SIGN_IN: '',
  } as unknown as Env
  db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('ada', 'ada@tack.test', 'Ada', ?)").run(
    await hashPassword('a long password'),
  )
  const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`http://localhost${path}`, init) as never, env)

  const login = await call('/api/login', { method: 'POST', body: JSON.stringify({ email: 'ada@tack.test', password: 'a long password' }) })
  expect(login.status).toBe(200)
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!

  const issue = await call('/api/issues', {
    method: 'POST',
    headers: { cookie },
    body: JSON.stringify({ title: 'From Node', status: 'todo', priority: 'none' }),
  })
  expect(issue.status).toBe(201)
  expect(
    ((await (await call('/api/issues', { headers: { cookie } })).json()) as { issues: { title: string }[] }).issues.map((row) => row.title),
  ).toContain('From Node')

  const upload = await call('/api/uploads', { method: 'POST', headers: { cookie, 'content-type': 'image/png' }, body: png })
  expect(upload.status).toBe(201)
  const served = await call(((await upload.json()) as { url: string }).url, { headers: { cookie } })
  expect(served.headers.get('content-type')).toBe('image/png')
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)
})

test('the limiter allows the limit per key per window', async () => {
  const limit = limiter({ limit: 2, period: 60 })
  const tries = [0, 1, 2].map(() => limit.limit({ key: 'a' }, 0))
  expect(await Promise.all(tries)).toEqual([{ success: true }, { success: true }, { success: false }])
  expect(await limit.limit({ key: 'b' }, 0)).toEqual({ success: true })
  expect(await limit.limit({ key: 'a' }, 60_000)).toEqual({ success: true })
})

test('kv keeps values and metadata, lists by prefix in pages, and drops what expired', async () => {
  const store = kv(new DatabaseSync(':memory:'))
  await store.put('grant:ada:1', JSON.stringify({ n: 1 }), { metadata: { client: 'c' } })
  await store.put('grant:ada:2', 'two', { expirationTtl: 60 })
  await store.put('grant:bob:1', 'other')
  await store.put('gone', 'x', { expiration: 1 })
  expect(await store.get('grant:ada:1', { type: 'json' })).toEqual({ n: 1 })
  expect(await store.get('grant:ada:2')).toBe('two')
  expect(await store.get('gone')).toBeNull()

  const first = await store.list({ prefix: 'grant:ada:', limit: 1 })
  expect(first).toMatchObject({ keys: [{ name: 'grant:ada:1', metadata: { client: 'c' } }], list_complete: false })
  const rest = await store.list({ prefix: 'grant:ada:', limit: 1, cursor: first.cursor })
  expect(rest.keys.map((key) => key.name)).toEqual(['grant:ada:2'])
  expect(rest.list_complete).toBe(true)

  await store.delete('grant:ada:1')
  expect(await store.get('grant:ada:1')).toBeNull()
})
