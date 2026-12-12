// The Worker's routes against a real local D1. Miniflare, the engine `cf dev` runs, holds the database (every
// migration applied), the uploads bucket and the login rate limit; the Worker's fetch runs here in Node with those bindings.
import { createHmac } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Miniflare } from 'miniflare'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { SESSION_COOKIE, createSession, hashPassword } from './auth'
import worker from './index'

const SECRET = 'test-secret'
const HOOK_SECRET = 'hook-secret'
const PASSWORD = 'correct horse battery staple'
const passwordHash = hashPassword(PASSWORD)
let mf: Miniflare
let env: Env

// A migration's statements, as `cf d1 migrations apply` runs them. D1's exec takes one statement per line, so a
// statement ends at a ';' that ends a line, and a trigger at its END;.
function statements(sql: string) {
  const found: string[] = []
  let current = ''
  let inTrigger = false
  for (const line of sql.split('\n')) {
    if (!line.trim() || /^\s*--/.test(line)) continue
    current += `${line}\n`
    if (/^\s*CREATE TRIGGER/i.test(line)) inTrigger = true
    if (inTrigger ? /^\s*END;\s*$/i.test(line) : /;\s*$/.test(line)) {
      found.push(current)
      current = ''
      inTrigger = false
    }
  }
  return found
}

beforeAll(async () => {
  mf = new Miniflare({
    workers: [
      {
        config: {
          name: 'tack-test',
          compatibilityDate: '2026-12-01',
          manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents: 'export default {}' } } },
          env: {
            DB: { type: 'd1', id: 'tack-test' },
            LOGIN_LIMIT: { type: 'rate-limit', namespace: '1001', simple: { limit: 5, period: 60 } },
            UPLOADS: { type: 'r2', name: 'tack-test-uploads' },
          },
        },
      },
    ],
  })
  const bindings = await mf.getBindings<Pick<Env, 'DB' | 'LOGIN_LIMIT' | 'UPLOADS'>>()
  env = { ...bindings, SESSION_SECRET: SECRET, GITHUB_WEBHOOK_SECRET: HOOK_SECRET, DEV_AUTO_SIGN_IN: '' } as Env
  const folder = join(import.meta.dirname, '../migrations')
  for (const file of readdirSync(folder).sort()) {
    await env.DB.batch(statements(readFileSync(join(folder, file), 'utf8')).map((sql) => env.DB.prepare(sql)))
  }
})

afterAll(() => mf?.dispose())

// Every test starts from the same three people, Ada the only one who can sign in, and nothing else.
beforeEach(async () => {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
  ).all<{ name: string }>()
  await env.DB.batch([
    ...results.map(({ name }) => env.DB.prepare(`DELETE FROM ${name}`)),
    env.DB.prepare('DELETE FROM sqlite_sequence'),
    env.DB.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('ada', 'ada@tack.test', 'Ada Lovelace', ?)").bind(await passwordHash),
    env.DB.prepare("INSERT INTO users (id, email, name) VALUES ('grace', 'grace@tack.test', 'Grace Hopper'), ('alan', 'alan@tack.test', 'Alan Turing')"),
    // Migration 0013's first project, which issues without one go to.
    env.DB.prepare("INSERT INTO projects (id, name, key) VALUES (1, 'Tack', 'TCK')"),
  ])
})

type Answer = { status: number; body: any; headers: Headers }

// The cookie a person would get by signing in now, at their current session version.
async function signedIn(as: string) {
  const user = await env.DB.prepare('SELECT session_version AS version FROM users WHERE id = ?').bind(as).first<{ version: number }>()
  return `${SESSION_COOKIE}=${await createSession(as, user?.version ?? 0, SECRET)}`
}

const cookieFrom = (answer: Answer) => answer.headers.get('set-cookie')!.split(';')[0]!

// Calls the Worker as a signed-in person (or nobody, with as: null), the way the app does.
async function call(method: string, path: string, body?: unknown, { as = 'ada' as string | null, cookie = '', ip = '' } = {}): Promise<Answer> {
  const headers = new Headers({ 'content-type': 'application/json' })
  const session = cookie || (as && (await signedIn(as)))
  if (session) headers.set('cookie', session)
  if (ip) headers.set('cf-connecting-ip', ip)
  const request = new Request(`https://tack.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  // An incoming request carries Cloudflare's cf properties; the Worker reads none of them.
  const response = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers }
}

const rows = async (sql: string, ...params: unknown[]) => (await env.DB.prepare(sql).bind(...params).all()).results

const notifications = (eventId?: number) =>
  rows(
    `SELECT user_id AS who, reason FROM notifications ${eventId ? 'WHERE event_id = ?' : ''} ORDER BY event_id, user_id`,
    ...(eventId ? [eventId] : []),
  )

async function newIssue(fields: Record<string, unknown> = {}, as = 'ada') {
  const created = await call('POST', '/api/issues', { title: 'An issue', status: 'todo', priority: 'none', ...fields }, { as })
  expect(created.status).toBe(201)
  return created.body as { number: number; key: string; projectId: number; labels: string[]; documents: number[]; assigneeId: string | null; dueDate: string | null }
}

async function comment(issue: number, body: string, { as = 'ada', parentId }: { as?: string; parentId?: number } = {}) {
  const created = await call('POST', `/api/issues/${issue}/comments`, { body, parentId }, { as })
  expect(created.status).toBe(201)
  return created.body as { id: number; mentions: string[]; parentId: number | null }
}

const activity = async (issue: number) => (await call('GET', `/api/issues/${issue}/activity`)).body as { id: number; kind: string; from: unknown; to: unknown }[]

describe('signing in', () => {
  test('GET /api/health answers without a session', async () => {
    expect(await call('GET', '/api/health', undefined, { as: null })).toMatchObject({ status: 200, body: { ok: true } })
  })

  test('POST /api/login sets a session cookie for the right password only', async () => {
    const wrong = await call('POST', '/api/login', { email: 'ada@tack.test', password: 'wrong' }, { as: null, ip: 'login-1' })
    expect(wrong).toMatchObject({ status: 401, body: { error: 'Wrong email or password' } })
    const noPassword = await call('POST', '/api/login', { email: 'grace@tack.test', password: '' }, { as: null, ip: 'login-1' })
    expect(noPassword.status).toBe(401)

    const right = await call('POST', '/api/login', { email: ' ADA@tack.test ', password: PASSWORD }, { as: null, ip: 'login-1' })
    expect(right).toMatchObject({ status: 200, body: { id: 'ada', email: 'ada@tack.test', name: 'Ada Lovelace' } })
    expect(right.body).not.toHaveProperty('passwordHash')
    const cookie = cookieFrom(right)
    expect((await call('GET', '/api/session', undefined, { cookie })).body).toMatchObject({ id: 'ada' })
  })

  test('POST /api/login allows five tries a minute per IP', async () => {
    const attempt = (ip: string) => call('POST', '/api/login', { email: 'ada@tack.test', password: 'wrong' }, { as: null, ip })
    for (let n = 0; n < 5; n++) expect((await attempt('login-2')).status).toBe(401)
    expect(await attempt('login-2')).toMatchObject({ status: 429, body: { error: expect.any(String) } })
    expect((await attempt('login-3')).status).toBe(401)
  })

  test('POST /api/logout clears the cookie', async () => {
    const answer = await call('POST', '/api/logout')
    expect(answer.status).toBe(204)
    expect(answer.headers.get('set-cookie')).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Max-Age=0`))
  })

  test('GET /api/session is the signed-in user, and nobody once they are deleted', async () => {
    expect((await call('GET', '/api/session')).body).toEqual({ id: 'ada', email: 'ada@tack.test', name: 'Ada Lovelace', avatarUrl: null })
    expect((await call('GET', '/api/session', undefined, { as: null })).status).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: `${SESSION_COOKIE}=ada.9999999999.forged` })).status).toBe(401)
    await rows("DELETE FROM users WHERE id = 'grace'")
    expect((await call('GET', '/api/session', undefined, { as: 'grace' })).status).toBe(401)
  })
})

describe('your account', () => {
  test('PATCH /api/account changes your own name and picture, and everyone sees them', async () => {
    const saved = await call('PATCH', '/api/account', { name: '  Ada King ', avatarUrl: 'https://example.com/ada.png' })
    expect(saved).toMatchObject({ status: 200, body: { id: 'ada', email: 'ada@tack.test', name: 'Ada King', avatarUrl: 'https://example.com/ada.png' } })
    expect((await call('GET', '/api/session')).body).toMatchObject({ name: 'Ada King', avatarUrl: 'https://example.com/ada.png' })
    expect((await call('GET', '/api/issues', undefined, { as: 'ada' })).body.users).toContainEqual({ id: 'ada', name: 'Ada King', avatarUrl: 'https://example.com/ada.png' })

    // A field left out keeps its value; null takes the picture away.
    expect((await call('PATCH', '/api/account', { avatarUrl: null })).body).toMatchObject({ name: 'Ada King', avatarUrl: null })
    expect(await rows("SELECT name FROM users WHERE id = 'grace'")).toEqual([{ name: 'Grace Hopper' }])
  })

  test.each([
    [{}],
    [{ name: '   ' }],
    [{ name: '​' }],
    [{ name: 'a'.repeat(81) }],
    [{ name: 42 }],
    [{ avatarUrl: 'http://example.com/a.png' }],
    [{ avatarUrl: 'javascript:alert(1)' }],
    [{ avatarUrl: 'not a url' }],
    [{ avatarUrl: `https://example.com/${'a'.repeat(2000)}` }],
    [[]],
  ])('PATCH /api/account refuses %j', async (body) => {
    expect(await call('PATCH', '/api/account', body)).toMatchObject({ status: 400, body: { error: expect.any(String) } })
    expect((await call('GET', '/api/session')).body).toMatchObject({ name: 'Ada Lovelace', avatarUrl: null })
  })

  test('POST /api/account/password needs the current password, and five tries a minute', async () => {
    const change = (currentPassword: string, newPassword = 'a brand new passphrase') =>
      call('POST', '/api/account/password', { currentPassword, newPassword })
    expect(await change('wrong')).toMatchObject({ status: 403, body: { error: 'Your current password is wrong.' } })
    expect((await change(PASSWORD, 'too short')).status).toBe(400)
    expect((await change(PASSWORD)).status).toBe(204)

    const login = (password: string) => call('POST', '/api/login', { email: 'ada@tack.test', password }, { as: null, ip: 'password-1' })
    expect((await login(PASSWORD)).status).toBe(401)
    expect((await login('a brand new passphrase')).status).toBe(200)

    expect((await change('wrong')).status).toBe(403)
    expect((await change('wrong')).status).toBe(403)
    expect((await change('wrong')).status).toBe(429)
  })

  test('a password change signs out every other session, and this browser gets a new cookie', async () => {
    // Lin, not Ada: the five-tries test above used up Ada's password limit for this minute.
    await rows("INSERT INTO users (id, email, name, password_hash) VALUES ('lin', 'lin@tack.test', 'Lin', ?)", await passwordHash)
    // Every device's cookie looks like this one: the same user at the same version.
    const here = await signedIn('lin')
    const ada = await signedIn('ada')
    const change = (currentPassword: string, cookie: string) =>
      call('POST', '/api/account/password', { currentPassword, newPassword: 'a brand new passphrase' }, { cookie })
    const session = async (cookie: string) => (await call('GET', '/api/session', undefined, { cookie })).status

    const changed = await change(PASSWORD, here)
    expect(changed.status).toBe(204)
    const renewed = cookieFrom(changed)
    expect(await session(here)).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: renewed })).body).toMatchObject({ id: 'lin' })
    // Someone else's sessions are untouched, and a refused change signs nobody out.
    expect(await session(ada)).toBe(200)
    expect((await change('wrong', renewed)).status).toBe(403)
    expect(await session(renewed)).toBe(200)
  })

  test('POST /api/account/sign-out-others signs out every other session and keeps this one', async () => {
    // Every device's cookie looks like this one: the same user at the same version.
    const here = await signedIn('ada')
    const session = async (cookie: string) => (await call('GET', '/api/session', undefined, { cookie })).status

    const answer = await call('POST', '/api/account/sign-out-others', undefined, { cookie: here })
    expect(answer.status).toBe(204)
    const renewed = cookieFrom(answer)
    expect(await session(here)).toBe(401)
    expect((await call('GET', '/api/session', undefined, { cookie: renewed })).body).toMatchObject({ id: 'ada' })
    // The password stays, and signing in again works.
    const login = await call('POST', '/api/login', { email: 'ada@tack.test', password: PASSWORD }, { as: null, ip: 'others-1' })
    expect(await session(cookieFrom(login))).toBe(200)
    expect((await call('POST', '/api/account/sign-out-others', undefined, { as: null })).status).toBe(401)
  })

  test("POST /api/account/password can't give a password to an account that has none", async () => {
    const answer = await call('POST', '/api/account/password', { currentPassword: '', newPassword: 'a brand new passphrase' }, { as: 'grace' })
    expect(answer.status).toBe(403)
    expect(await rows("SELECT password_hash FROM users WHERE id = 'grace'")).toEqual([{ password_hash: null }])
  })
})

describe('issues', () => {
  test('POST /api/issues records its creation and tells the assignee', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red')")
    const issue = await newIssue({ assigneeId: 'grace', labels: ['Bug'] })
    expect(issue).toMatchObject({ number: 1, labels: ['Bug'], documents: [], assigneeId: 'grace' })
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created'])
    expect(await notifications()).toEqual([{ who: 'grace', reason: 'assigned' }])

    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', assigneeId: 'nobody' })).status).toBe(400)
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', labels: ['Nope'] })).status).toBe(400)
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', parentNumber: 99 })).status).toBe(400)
  })

  test('GET /api/issues lists every issue with the labels and the people', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red')")
    await newIssue({ title: 'First' })
    await newIssue({ title: 'Second', parentNumber: 1 })
    const { status, body } = await call('GET', '/api/issues')
    expect(status).toBe(200)
    expect(body.issues.map((issue: { title: string; parentNumber: number | null }) => [issue.title, issue.parentNumber])).toEqual([
      ['First', null],
      ['Second', 1],
    ])
    expect(body.labels).toEqual([{ name: 'Bug', color: 'red' }])
    expect(body.projects).toEqual([{ id: 1, name: 'Tack', key: 'TCK', archived: false, formerKeys: [] }])
    expect(body.users).toEqual([
      { id: 'ada', name: 'Ada Lovelace', avatarUrl: null },
      { id: 'alan', name: 'Alan Turing', avatarUrl: null },
      { id: 'grace', name: 'Grace Hopper', avatarUrl: null },
    ])
  })

  test('PATCH /api/issues/:number records each change once, a label change as both sorted lists', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('API', 'blue'), ('UI', 'green')")
    await newIssue({ labels: ['UI'] })
    const patch = (body: unknown) => call('PATCH', '/api/issues/1', body)

    expect((await patch({ status: 'done', labels: ['Bug', 'API', 'UI'] })).body).toMatchObject({ status: 'done', labels: ['API', 'Bug', 'UI'] })
    expect((await patch({ status: 'done', labels: ['UI', 'Bug', 'API'] })).status).toBe(200)
    expect((await patch({ labels: [] })).body.labels).toEqual([])
    expect((await activity(1)).map(({ kind, from, to }) => [kind, from, to])).toEqual([
      ['created', null, null],
      ['status', 'todo', 'done'],
      ['labels', ['UI'], ['API', 'Bug', 'UI']],
      ['labels', ['API', 'Bug', 'UI'], []],
    ])

    expect((await patch({ labels: ['Nope'] })).status).toBe(400)
    expect((await patch({ parentNumber: 1 })).status).toBe(400)
    expect((await call('PATCH', '/api/issues/99', { status: 'done' })).status).toBe(404)
  })

  test('a due date is set on a new issue, changed and cleared by PATCH, each change recorded once', async () => {
    const { number } = await newIssue({ dueDate: '2028-02-29' })
    expect((await call('GET', '/api/issues')).body.issues[0]).toMatchObject({ number, dueDate: '2028-02-29' })
    expect((await call('PATCH', `/api/issues/${number}`, { dueDate: '2028-03-01' })).body).toMatchObject({ dueDate: '2028-03-01' })
    await call('PATCH', `/api/issues/${number}`, { dueDate: '2028-03-01' })
    expect((await call('PATCH', `/api/issues/${number}`, { dueDate: null })).body).toMatchObject({ dueDate: null })
    expect((await activity(number)).filter((event) => event.kind === 'due-date').map(({ from, to }) => [from, to])).toEqual([
      ['2028-02-29', '2028-03-01'],
      ['2028-03-01', null],
    ])
    expect((await newIssue()).dueDate).toBeNull()
    expect(await call('PATCH', `/api/issues/${number}`, { dueDate: '2026-02-30' })).toMatchObject({ status: 400, body: { error: 'dueDate must be a date like 2026-12-31, or null' } })
  })

  test('a new issue goes above every other, and PATCH sortOrder moves one without counting as an edit', async () => {
    const order = async () =>
      ((await call('GET', '/api/issues')).body.issues as { number: number; sortOrder: number }[])
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((issue) => issue.number)
    const first = await newIssue()
    const second = await newIssue()
    expect(await order()).toEqual([second.number, first.number])
    expect((await newIssue({ sortOrder: -0.5 })).number).toBe(3)
    expect(await order()).toEqual([second.number, 3, first.number])

    const edited = async () => (await rows('SELECT updated_at AS at FROM issues WHERE number = ?', first.number))[0]!.at
    const before = await edited()
    expect((await call('PATCH', `/api/issues/${first.number}`, { sortOrder: -10.5 })).body).toMatchObject({ sortOrder: -10.5 })
    expect(await order()).toEqual([first.number, second.number, 3])
    expect(await edited()).toBe(before)
    expect((await activity(first.number)).map((event) => event.kind)).toEqual(['created'])

    // Moved into another group: its value changes too, and that is an edit.
    expect((await call('PATCH', `/api/issues/${first.number}`, { status: 'done', sortOrder: 1.5 })).body).toMatchObject({ status: 'done', sortOrder: 1.5 })
    expect((await activity(first.number)).map((event) => event.kind)).toEqual(['created', 'status'])
    expect(await call('PATCH', `/api/issues/${first.number}`, { sortOrder: null })).toMatchObject({ status: 400, body: { error: 'sortOrder must be a number' } })
  })

  test('PATCH /api/issues/:number links documents', async () => {
    const document = (await call('POST', '/api/documents', { title: 'Spec' })).body as { id: number }
    await newIssue()
    expect((await call('PATCH', '/api/issues/1', { documents: [document.id] })).body.documents).toEqual([document.id])
    expect((await call('PATCH', '/api/issues/1', { documents: [999] })).status).toBe(400)
  })

  test('PUT and DELETE /api/issues/:number/relations/:other set and remove a relation, recorded on both issues', async () => {
    await newIssue()
    await newIssue()
    const set = await call('PUT', '/api/issues/1/relations/2', { type: 'blocked-by' })
    expect(set.status).toBe(200)
    expect(set.body.map((issue: { relations: unknown }) => issue.relations)).toEqual([[{ type: 'blocked-by', number: 2 }], [{ type: 'blocks', number: 1 }]])
    expect((await call('PUT', '/api/issues/1/relations/2', { type: 'blocked-by' })).status).toBe(200)

    const removed = await call('DELETE', '/api/issues/2/relations/1')
    expect(removed.body.map((issue: { relations: unknown }) => issue.relations)).toEqual([[], []])
    expect((await activity(1)).filter((event) => event.kind === 'relation').map(({ from, to }) => [from, to])).toEqual([
      [null, { type: 'blocked-by', number: 2 }],
      [{ type: 'blocked-by', number: 2 }, null],
    ])
    expect((await activity(2)).filter((event) => event.kind === 'relation').map(({ from, to }) => [from, to])).toEqual([
      [null, { type: 'blocks', number: 1 }],
      [{ type: 'blocks', number: 1 }, null],
    ])

    expect((await call('PUT', '/api/issues/1/relations/1', { type: 'related' })).status).toBe(400)
    expect((await call('PUT', '/api/issues/1/relations/9', { type: 'related' })).status).toBe(404)
  })

  test('GET /api/issues/:number/activity is the issue\'s events, oldest first', async () => {
    await newIssue()
    await newIssue()
    await comment(1, 'Hello')
    await call('PATCH', '/api/issues/1', { priority: 'high' })
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created', 'comment', 'priority'])
    expect((await activity(2)).map((event) => event.kind)).toEqual(['created'])
  })

  test('POST /api/projects adds a project, and refuses a key twice', async () => {
    expect(await call('POST', '/api/projects', { name: ' Website ', key: 'web' })).toMatchObject({ status: 201, body: { id: 2, name: 'Website', key: 'WEB' } })
    expect((await call('POST', '/api/projects', { name: 'Another', key: 'WEB' })).status).toBe(409)
    expect((await call('POST', '/api/projects', { name: 'Website', key: 'W' })).status).toBe(400)
  })

  test('DELETE /api/projects/:id deletes only a project with no issues, and never the last open one', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ projectId: 2 })
    expect(await call('DELETE', '/api/projects/2')).toMatchObject({ status: 409, body: { error: 'Only a project with no issues can be deleted; archive it instead' } })
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    expect((await call('DELETE', '/api/projects/2')).status).toBe(204)
    expect((await call('GET', '/api/issues')).body.projects.map((project: { key: string }) => project.key)).toEqual(['TCK'])
    expect((await call('DELETE', '/api/projects/2')).status).toBe(404)
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    await rows('DELETE FROM issues')
    expect(await call('DELETE', '/api/projects/1')).toMatchObject({ status: 409, body: { error: "The last open project can't be deleted" } })
  })

  test('PATCH /api/projects/:id renames a project, and refuses a bad body or a missing project', async () => {
    await newIssue()
    expect(await call('PATCH', '/api/projects/1', { name: ' Tack app ' })).toMatchObject({ status: 200, body: { id: 1, name: 'Tack app', key: 'TCK', archived: false } })
    expect((await call('GET', '/api/issues')).body.issues[0].key).toBe('TCK-1')
    expect(await call('PATCH', '/api/projects/1', { archived: null })).toMatchObject({ status: 400, body: { error: 'archived must be true or false' } })
    expect((await call('PATCH', '/api/projects/1', { id: 2 })).status).toBe(400)
    expect((await call('PATCH', '/api/projects/9', { name: 'x' })).status).toBe(404)
  })

  test("a new key renames the project's issues' keys, and the old keys keep finding them", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ projectId: 2 })
    await newIssue({ projectId: 2 })
    expect((await call('PATCH', '/api/projects/2', { key: 'site' })).body).toMatchObject({ key: 'SITE', formerKeys: ['WEB'] })
    const keys = async () =>
      (await call('GET', '/api/issues')).body.issues.map((issue: { key: string; formerKeys: string[] }) => [issue.key, [...issue.formerKeys].sort()])
    expect(await keys()).toEqual([
      ['SITE-1', ['WEB-1']],
      ['SITE-2', ['WEB-2']],
    ])
    // Numbering goes on where it was.
    expect((await newIssue({ projectId: 2 })).key).toBe('SITE-3')
    // Another project can't take the old key; this one can take it back, and its keys stop being former keys.
    expect((await call('POST', '/api/projects', { name: 'Web', key: 'WEB' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/1', { key: 'WEB' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/1', { key: 'SITE' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/2', { key: 'WEB' })).body).toMatchObject({ key: 'WEB', formerKeys: ['SITE'] })
    expect(await keys()).toEqual([
      ['WEB-1', ['SITE-1']],
      ['WEB-2', ['SITE-2']],
      ['WEB-3', ['SITE-3']],
    ])
    // The same key again changes nothing.
    expect((await call('PATCH', '/api/projects/2', { key: 'WEB' })).body).toMatchObject({ key: 'WEB', formerKeys: ['SITE'] })
  })

  test('an archived project takes no issue without a project id, and the last open one stays open', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    expect((await call('PATCH', '/api/projects/1', { archived: true })).body).toMatchObject({ archived: true })
    expect(await newIssue()).toMatchObject({ projectId: 2, key: 'WEB-1' })
    expect(await call('PATCH', '/api/projects/2', { archived: true })).toMatchObject({ status: 409, body: { error: "The last open project can't be archived" } })
    // Its issues stay where they are, and it can still be renamed or unarchived.
    expect((await call('PATCH', '/api/projects/1', { name: 'Old Tack' })).body).toMatchObject({ name: 'Old Tack', archived: true })
    expect((await call('PATCH', '/api/projects/1', { archived: false })).body).toMatchObject({ archived: false })
    expect((await call('PATCH', '/api/projects/2', { archived: true })).status).toBe(200)
  })

  test("a deleted project's key stays taken while an issue's old key uses it, and is free again otherwise", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await call('POST', '/api/projects', { name: 'Scratch', key: 'TMP' })
    await newIssue({ projectId: 2 })
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    await call('DELETE', '/api/projects/2')
    await call('DELETE', '/api/projects/3')
    // WEB-1 still opens the issue that moved to TCK, so no new project may number its own WEB-1.
    expect(await call('POST', '/api/projects', { name: 'Web again', key: 'WEB' })).toMatchObject({
      status: 409,
      body: { error: 'The key WEB is taken: another project has it or once had it' },
    })
    expect((await call('POST', '/api/projects', { name: 'Scratch again', key: 'TMP' })).status).toBe(201)
    // A key that starts another key's letters isn't taken by it.
    expect((await call('POST', '/api/projects', { name: 'We', key: 'WE' })).status).toBe(201)
  })

  test("an issue's key counts in its project, and a move keeps the old key finding it", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    expect(await newIssue()).toMatchObject({ number: 1, projectId: 1, key: 'TCK-1' })
    expect(await newIssue({ projectId: 2 })).toMatchObject({ number: 2, projectId: 2, key: 'WEB-1' })
    expect(await newIssue({ projectId: 2 })).toMatchObject({ number: 3, key: 'WEB-2' })
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', projectId: 9 })).status).toBe(400)

    // TCK-1 moves to WEB as WEB-3 (WEB-1 is taken), and back to TCK as TCK-2: numbers are never reused.
    expect((await call('PATCH', '/api/issues/1', { projectId: 2 })).body).toMatchObject({ projectId: 2, key: 'WEB-3', formerKeys: ['TCK-1'] })
    expect((await call('PATCH', '/api/issues/1', { projectId: 2, priority: 'high' })).body).toMatchObject({ key: 'WEB-3', priority: 'high' })
    expect((await call('PATCH', '/api/issues/1', { projectId: 1 })).body).toMatchObject({ key: 'TCK-2', formerKeys: ['TCK-1', 'WEB-3'] })
    expect((await newIssue()).key).toBe('TCK-3')
    expect((await call('PATCH', '/api/issues/1', { projectId: 9 })).status).toBe(400)
    expect((await call('PATCH', '/api/issues/99', { projectId: 2 })).status).toBe(404)
  })

  test('a move is recorded in the activity with both project ids, and staying put records nothing', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ assigneeId: 'grace' })
    await call('PATCH', '/api/issues/1', { projectId: 2 })
    await call('PATCH', '/api/issues/1', { projectId: 2 })
    const { body } = await call('GET', '/api/issues/1/activity')
    expect(body.filter((event: { kind: string }) => event.kind === 'project')).toMatchObject([{ userId: 'ada', from: 1, to: 2 }])
    // The assignee hears about it, as about any other change.
    expect(await notifications(body.at(-1).id)).toEqual([{ who: 'grace', reason: 'activity' }])
  })

  test('POST /api/labels takes the least-used color, and refuses a name in any case twice', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange')")
    expect(await call('POST', '/api/labels', { name: 'API' })).toMatchObject({ status: 201, body: { name: 'API', color: 'green' } })
    expect(await call('POST', '/api/labels', { name: 'Docs', color: 'red' })).toMatchObject({ status: 201, body: { color: 'red' } })
    expect((await call('POST', '/api/labels', { name: 'bug' })).status).toBe(409)
  })

  test('PATCH /api/labels/:name renames a label on its issues too, and changes its color', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange'), ('A/B', 'gray')")
    await newIssue({ labels: ['Bug', 'UI'] })
    await newIssue({ labels: ['Bug'] })
    expect(await call('PATCH', '/api/labels/Bug', { name: ' Defect ' })).toMatchObject({ status: 200, body: { name: 'Defect', color: 'red' } })
    expect(await rows('SELECT issue_number, label_name FROM issue_labels ORDER BY issue_number, label_name')).toEqual([
      { issue_number: 1, label_name: 'Defect' },
      { issue_number: 1, label_name: 'UI' },
      { issue_number: 2, label_name: 'Defect' },
    ])
    expect(await call('PATCH', '/api/labels/Defect', { color: 'blue' })).toMatchObject({ status: 200, body: { name: 'Defect', color: 'blue' } })
    // A case-only rename is the same label; a name another label has, in any case, is taken.
    expect(await call('PATCH', '/api/labels/Defect', { name: 'DEFECT', color: 'green' })).toMatchObject({ status: 200, body: { name: 'DEFECT', color: 'green' } })
    expect((await call('PATCH', '/api/labels/DEFECT', { name: 'ui' })).status).toBe(409)
    expect(await call('PATCH', `/api/labels/${encodeURIComponent('A/B')}`, { name: 'AB' })).toMatchObject({ status: 200, body: { name: 'AB' } })
    expect((await call('GET', '/api/issues')).body.labels).toEqual([
      { name: 'AB', color: 'gray' },
      { name: 'DEFECT', color: 'green' },
      { name: 'UI', color: 'orange' },
    ])
    expect((await call('PATCH', '/api/labels/Nope', { color: 'red' })).status).toBe(404)
    expect((await call('PATCH', '/api/labels/%E0', { color: 'red' })).status).toBe(404)
    expect((await call('PATCH', '/api/labels/UI', { color: 'pink' })).status).toBe(400)
    expect((await call('PATCH', '/api/labels/UI', {})).status).toBe(400)
  })

  test('DELETE /api/labels/:name deletes a label and takes it off its issues', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange')")
    await newIssue({ labels: ['Bug', 'UI'] })
    expect((await call('DELETE', '/api/labels/Bug')).status).toBe(204)
    expect(await rows('SELECT label_name FROM issue_labels')).toEqual([{ label_name: 'UI' }])
    expect((await call('GET', '/api/issues')).body.labels).toEqual([{ name: 'UI', color: 'orange' }])
    expect((await call('DELETE', '/api/labels/Bug')).status).toBe(404)
  })
})

describe('comments', () => {
  test('POST /api/issues/:number/comments adds a comment or a one-level reply', async () => {
    await newIssue()
    const parent = await comment(1, 'Question for @grace hopper')
    expect(parent).toMatchObject({ parentId: null, mentions: ['grace'] })
    expect(await comment(1, 'Answer', { as: 'grace', parentId: parent.id })).toMatchObject({ parentId: parent.id })

    const reply = (await activity(1)).at(-1)!
    expect((await call('POST', '/api/issues/1/comments', { body: 'Deeper', parentId: reply.id })).status).toBe(404)
    await newIssue()
    expect((await call('POST', '/api/issues/2/comments', { body: 'Elsewhere', parentId: parent.id })).status).toBe(404)
    expect((await call('POST', '/api/issues/9/comments', { body: 'Nowhere' })).status).toBe(404)
  })

  test('PATCH /api/issues/:number/comments/:id edits only your own comment', async () => {
    await newIssue()
    const { id } = await comment(1, 'Mine')
    expect((await call('PATCH', `/api/issues/1/comments/${id}`, { body: 'Taken over' }, { as: 'grace' })).status).toBe(404)
    const edited = await call('PATCH', `/api/issues/1/comments/${id}`, { body: 'Mine, edited' })
    expect(edited).toMatchObject({ status: 200, body: { body: 'Mine, edited', editedAt: expect.any(String), userId: 'ada' } })
    expect((await activity(1)).find((event) => event.id === id)).toMatchObject({ body: 'Mine, edited' })
  })

  test('DELETE /api/issues/:number/comments/:id deletes only your own, with its replies and every reaction on them', async () => {
    await newIssue()
    const kept = await comment(1, 'Unrelated')
    const parent = await comment(1, 'Parent')
    const reply = await comment(1, 'Reply', { as: 'grace', parentId: parent.id })
    for (const id of [kept.id, parent.id, reply.id]) await call('POST', `/api/issues/1/comments/${id}/reactions`, { emoji: '👍' })

    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`, undefined, { as: 'grace' })).status).toBe(404)
    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`)).status).toBe(204)
    expect((await activity(1)).map((event) => event.id)).toEqual([1, kept.id])
    expect(await rows('SELECT event_id AS id FROM comment_reactions')).toEqual([{ id: kept.id }])
    expect(await notifications(reply.id)).toEqual([])
    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`)).status).toBe(404)
  })

  test('POST /api/issues/:number/comments/:id/reactions toggles your own reaction only', async () => {
    await newIssue()
    const { id } = await comment(1, 'React to me')
    const react = (emoji: string, as: string) => call('POST', `/api/issues/1/comments/${id}/reactions`, { emoji }, { as })

    expect((await react('👍', 'ada')).body).toEqual([{ emoji: '👍', userId: 'ada' }])
    expect((await react('👍', 'grace')).body).toEqual([
      { emoji: '👍', userId: 'ada' },
      { emoji: '👍', userId: 'grace' },
    ])
    expect((await react('🎉', 'ada')).body).toHaveLength(3)
    expect((await react('👍', 'ada')).body).toEqual([
      { emoji: '👍', userId: 'grace' },
      { emoji: '🎉', userId: 'ada' },
    ])
    expect((await react('👍', 'ada')).body).toHaveLength(3)

    expect((await call('POST', '/api/issues/1/comments/1/reactions', { emoji: '👍' })).status).toBe(404)
    expect((await react('👍👍', 'ada')).status).toBe(400)
  })
})

describe('the Inbox', () => {
  test('a comment tells whoever it mentions, the author it replies to, and the assignee, each once, never the one who wrote it', async () => {
    await newIssue({ assigneeId: 'grace' })
    const question = await comment(1, 'Over to you', { as: 'alan' })
    expect(await notifications(question.id)).toEqual([{ who: 'grace', reason: 'activity' }])

    const answer = await comment(1, '@Grace Hopper and @Ada Lovelace, see this', { parentId: question.id })
    expect(await notifications(answer.id)).toEqual([
      { who: 'alan', reason: 'reply' },
      { who: 'grace', reason: 'mention' },
    ])

    const own = await comment(1, 'Note to self @Grace Hopper', { as: 'grace' })
    expect(await notifications(own.id)).toEqual([])
  })

  test('an edit tells people newly mentioned and leaves the rest as they were', async () => {
    await newIssue()
    const { id } = await comment(1, 'Plain')
    expect(await notifications(id)).toEqual([])
    await call('PATCH', `/api/issues/1/comments/${id}`, { body: '@Alan Turing, look' })
    await call('PATCH', `/api/issues/1/comments/${id}`, { body: '@Alan Turing and @Grace Hopper, look' })
    expect(await notifications(id)).toEqual([
      { who: 'alan', reason: 'mention' },
      { who: 'grace', reason: 'mention' },
    ])
  })

  test('reassigning tells the new assignee it is theirs and the old one as activity', async () => {
    await newIssue({ assigneeId: 'grace' })
    await call('PATCH', '/api/issues/1', { assigneeId: 'alan' })
    const event = (await activity(1)).at(-1)!
    expect(event).toMatchObject({ kind: 'assignee', from: 'grace', to: 'alan' })
    expect(await notifications(event.id)).toEqual([
      { who: 'alan', reason: 'assigned' },
      { who: 'grace', reason: 'activity' },
    ])

    await call('PATCH', '/api/issues/1', { assigneeId: 'ada' })
    expect(await notifications((await activity(1)).at(-1)!.id)).toEqual([{ who: 'alan', reason: 'activity' }])
  })

  test('a relation tells the assignees of both issues', async () => {
    await newIssue({ assigneeId: 'grace' })
    await newIssue({ assigneeId: 'alan' })
    await call('PUT', '/api/issues/1/relations/2', { type: 'related' })
    expect(await notifications()).toEqual([
      { who: 'grace', reason: 'assigned' },
      { who: 'alan', reason: 'assigned' },
      { who: 'grace', reason: 'activity' },
      { who: 'alan', reason: 'activity' },
    ])
  })

  test('GET /api/inbox lists your notifications newest first, with their issue and event', async () => {
    await newIssue({ title: 'Yours', assigneeId: 'ada' }, 'grace')
    await comment(1, 'Ping @Ada Lovelace', { as: 'alan' })
    await comment(1, 'Ping @Grace Hopper', { as: 'alan' })
    const { status, body } = await call('GET', '/api/inbox')
    expect(status).toBe(200)
    expect(body.map((entry: { reason: string; readAt: unknown; issue: unknown; event: { kind: string } }) => [entry.reason, entry.readAt, entry.issue, entry.event.kind])).toEqual([
      ['activity', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'comment'],
      ['mention', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'comment'],
      ['assigned', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'created'],
    ])
  })

  test('GET /api/inbox?today= records each open issue assigned to you that is due by then, once per due date', async () => {
    await newIssue({ title: 'Due yesterday', assigneeId: 'ada', dueDate: '2026-12-11' }, 'grace')
    await newIssue({ title: 'Due today', assigneeId: 'ada', dueDate: '2026-12-12' }, 'grace')
    await newIssue({ title: 'Due tomorrow', assigneeId: 'ada', dueDate: '2026-12-13' }, 'grace')
    await newIssue({ title: 'Done', assigneeId: 'ada', dueDate: '2026-12-01', status: 'done' }, 'grace')
    await newIssue({ title: "Grace's", assigneeId: 'grace', dueDate: '2026-12-01' })
    await newIssue({ title: 'No due date', assigneeId: 'ada' }, 'grace')
    const dueEvents = () => rows("SELECT issue_number AS issue, user_id AS who, to_value AS day FROM issue_events WHERE kind = 'due' ORDER BY issue_number")

    const { body } = await call('GET', '/api/inbox?today=2026-12-12')
    expect(await dueEvents()).toEqual([
      { issue: 1, who: null, day: '2026-12-11' },
      { issue: 2, who: null, day: '2026-12-12' },
    ])
    expect(body.filter((entry: { event: { kind: string } }) => entry.event.kind === 'due').map((entry: { reason: string; issue: { number: number }; event: { to: string; userId: null } }) => [entry.reason, entry.issue.number, entry.event.to, entry.event.userId])).toEqual([
      ['activity', 2, '2026-12-12', null],
      ['activity', 1, '2026-12-11', null],
    ])

    // Again, and without a day: nothing new. A new due date reached is recorded again.
    await call('GET', '/api/inbox?today=2026-12-12')
    await call('GET', '/api/inbox')
    expect(await dueEvents()).toHaveLength(2)
    await call('PATCH', '/api/issues/3', { dueDate: '2026-12-12' })
    await call('PATCH', '/api/issues/1', { dueDate: '2026-12-12' })
    await call('GET', '/api/inbox?today=2026-12-12')
    expect((await dueEvents()).map(({ issue, day }) => [issue, day])).toEqual([
      [1, '2026-12-11'],
      [1, '2026-12-12'],
      [2, '2026-12-12'],
      [3, '2026-12-12'],
    ])
    expect(await call('GET', '/api/inbox?today=2026-02-30')).toMatchObject({ status: 400, body: { error: 'today must be a date like 2026-12-31' } })
  })

  test('PATCH /api/inbox marks your notifications on those issues read or unread, and no one else\'s', async () => {
    await newIssue({ assigneeId: 'ada' }, 'grace')
    await newIssue({ assigneeId: 'ada' }, 'grace')
    await rows("UPDATE issues SET assignee_id = 'grace'")
    await comment(1, 'For both @Ada Lovelace', { as: 'alan' })
    const readAt = async () => rows('SELECT user_id AS who, event_id AS event, read_at IS NOT NULL AS read FROM notifications ORDER BY id')

    expect((await call('PATCH', '/api/inbox', { issues: [1], read: true })).status).toBe(204)
    expect(await readAt()).toEqual([
      { who: 'ada', event: 1, read: 1 },
      { who: 'ada', event: 2, read: 0 },
      { who: 'ada', event: 3, read: 1 },
      { who: 'grace', event: 3, read: 0 },
    ])
    await call('PATCH', '/api/inbox', { issues: [1, 2], read: false })
    expect((await readAt()).every((row) => row.read === 0)).toBe(true)
    expect((await call('PATCH', '/api/inbox', { issues: [], read: true })).status).toBe(400)
  })
})

describe('documents', () => {
  test('POST /api/documents starts one by the signed-in user', async () => {
    const created = await call('POST', '/api/documents', { title: 'Spec', icon: 'map', color: 'blue' })
    expect(created).toMatchObject({ status: 201, body: { id: 1, title: 'Spec', icon: 'map', color: 'blue', authorId: 'ada', lastEditedBy: 'ada' } })
    expect((await call('POST', '/api/documents', { color: 'pink' })).status).toBe(400)
  })

  test('GET /api/documents lists them, last updated first', async () => {
    await call('POST', '/api/documents', { title: 'Old' })
    await call('POST', '/api/documents', { title: 'New' })
    await call('PATCH', '/api/documents/1', { content: 'Touched' })
    expect((await call('GET', '/api/documents')).body.map((document: { title: string }) => document.title)).toEqual(['Old', 'New'])
  })

  test('PATCH /api/documents/:id saves the fields given and who saved last', async () => {
    await call('POST', '/api/documents', { title: 'Spec', content: 'Draft' })
    const saved = await call('PATCH', '/api/documents/1', { title: 'Spec v2' }, { as: 'grace' })
    expect(saved.body).toMatchObject({ title: 'Spec v2', content: 'Draft', authorId: 'ada', lastEditedBy: 'grace' })
    expect((await call('PATCH', '/api/documents/9', { title: 'x' })).status).toBe(404)
  })

  test('DELETE /api/documents/:id deletes it and unlinks it from every issue', async () => {
    await call('POST', '/api/documents', { title: 'Spec' })
    await newIssue({ documents: [1] })
    expect((await call('DELETE', '/api/documents/1')).status).toBe(204)
    expect((await call('GET', '/api/issues')).body.issues[0].documents).toEqual([])
    expect((await call('DELETE', '/api/documents/1')).status).toBe(404)
  })
})

describe('failures', () => {
  test('an unknown route is a JSON 404, and every /api route but health and login needs a session', async () => {
    expect(await call('GET', '/api/nope')).toMatchObject({ status: 404, body: { error: 'Not found' } })
    expect((await call('GET', '/api/issues', undefined, { as: null })).status).toBe(401)
    expect((await call('GET', '/api/documents', undefined, { as: null })).status).toBe(401)
  })

  test('a database error is a JSON 500, with the details only in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await env.DB.prepare('ALTER TABLE labels RENAME TO labels_gone').run()
    try {
      const answer = await call('GET', '/api/issues')
      expect(answer).toMatchObject({ status: 500, body: { error: expect.any(String) } })
      expect(answer.body.error).not.toMatch(/labels|SQLITE/)
      expect(log).toHaveBeenCalledWith('GET /api/issues failed', expect.objectContaining({ message: expect.stringMatching(/no such table: labels/) }))
    } finally {
      await env.DB.prepare('ALTER TABLE labels_gone RENAME TO labels').run()
      log.mockRestore()
    }
  })
})

describe('uploads', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const send = async (request: Request, as: string | null) => {
    if (as) request.headers.set('cookie', await signedIn(as))
    return worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
  }
  const upload = async (body: BodyInit, { as = 'ada' as string | null, type = 'image/png' } = {}) => {
    const response = await send(new Request('https://tack.test/api/uploads', { method: 'POST', headers: { 'content-type': type }, body }), as)
    return { status: response.status, body: (await response.json()) as { url?: string; error?: string } }
  }
  const download = (path: string, as: string | null = 'ada') => send(new Request(`https://tack.test${path}`), as)
  const stored = async () => (await env.UPLOADS.list()).objects.length

  test('POST /api/uploads stores an image and GET serves it back to signed-in people only', async () => {
    // The claimed type doesn't count: the bytes say PNG.
    const created = await upload(png, { type: 'text/html' })
    expect(created.status).toBe(201)
    expect(created.body.url).toMatch(/^\/api\/uploads\/[0-9a-f-]{36}$/)

    const served = await download(created.body.url!, 'grace')
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(served.headers.get('x-content-type-options')).toBe('nosniff')
    expect(served.headers.get('cache-control')).toMatch(/^private/)
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(png)

    expect((await download(created.body.url!, null)).status).toBe(401)
    expect((await download('/api/uploads/00000000-0000-0000-0000-000000000000')).status).toBe(404)
  })

  test('POST /api/uploads takes PNG, JPEG, GIF and WebP only, up to 10 MB, from signed-in people', async () => {
    const before = await stored()
    expect((await upload(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).status).toBe(201)
    expect((await upload(new TextEncoder().encode('GIF89a...'))).status).toBe(201)
    expect((await upload(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).status).toBe(201)

    const svg = await upload('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', { type: 'image/svg+xml' })
    expect(svg).toMatchObject({ status: 415, body: { error: expect.any(String) } })
    expect((await upload(new Uint8Array())).status).toBe(415)
    const big = new Uint8Array(10 * 1024 * 1024 + 1)
    big.set(png)
    expect((await upload(big)).status).toBe(413)
    expect((await upload(png, { as: null })).status).toBe(401)
    expect(await stored()).toBe(before + 3)
  })

  // The daily sweep, run as the Cron Trigger runs it, at a time of the test's choosing.
  const DAY = 24 * 60 * 60 * 1000
  const sweep = (at: number) => worker.scheduled!({ scheduledTime: at, cron: '0 3 * * *', noRetry() {} } as ScheduledController, env)
  const exists = async (url: string) => (await env.UPLOADS.head(url.split('/').pop()!)) !== null && (await env.DB.prepare('SELECT 1 FROM uploads WHERE id = ?').bind(url.split('/').pop()).first()) !== null
  const markdown = (url: string) => `Look: ![shot](${url})`

  test('POST /api/uploads records who uploaded it and when', async () => {
    const { body } = await upload(png)
    const row = await env.DB.prepare('SELECT uploaded_by, uploaded_at, last_seen FROM uploads').first<{ uploaded_by: string; uploaded_at: string; last_seen: string }>()
    expect(row).toMatchObject({ uploaded_by: 'ada' })
    expect(row!.last_seen).toBe(row!.uploaded_at)
    expect(await exists(body.url!)).toBe(true)
  })

  test('the sweep deletes an upload no text uses once it is two days old, and keeps a new one', async () => {
    const { body } = await upload(png)
    await sweep(Date.now() + DAY)
    expect(await exists(body.url!)).toBe(true)
    await sweep(Date.now() + 2 * DAY + 60_000)
    expect(await exists(body.url!)).toBe(false)
    expect((await download(body.url!)).status).toBe(404)
  })

  test('the sweep keeps an upload a description, comment, reply or document uses, however old', async () => {
    const urls = await Promise.all([1, 2, 3, 4].map(async () => (await upload(png)).body.url!))
    const issue = await newIssue({ description: markdown(urls[0]!) })
    const parent = await comment(issue.number, markdown(urls[1]!))
    await comment(issue.number, markdown(urls[2]!), { parentId: parent.id })
    expect((await call('POST', '/api/documents', { title: 'Notes', content: markdown(urls[3]!) })).status).toBe(201)
    await sweep(Date.now() + 30 * DAY)
    for (const url of urls) expect(await exists(url)).toBe(true)
  })

  test('an image two texts share survives one of them being deleted', async () => {
    const { body } = await upload(png)
    const first = (await call('POST', '/api/documents', { title: 'One', content: markdown(body.url!) })).body
    await call('POST', '/api/documents', { title: 'Two', content: markdown(body.url!) })
    expect((await call('DELETE', `/api/documents/${first.id}`)).status).toBe(204)
    await sweep(Date.now() + 30 * DAY)
    expect(await exists(body.url!)).toBe(true)
  })

  test('an image taken out of its text stays two days from the last sweep that saw it, then goes', async () => {
    const { body } = await upload(png)
    const document = (await call('POST', '/api/documents', { title: 'Draft', content: markdown(body.url!) })).body
    const seen = Date.now() + 10 * DAY
    await sweep(seen)
    await call('PATCH', `/api/documents/${document.id}`, { content: 'No picture after all' })
    await sweep(seen + DAY)
    expect(await exists(body.url!)).toBe(true)
    await sweep(seen + 2 * DAY + 60_000)
    expect(await exists(body.url!)).toBe(false)
  })

  test('POST /api/dev/sweep-uploads exists only under pnpm dev on localhost', async () => {
    const { body } = await upload(png)
    await env.DB.prepare("UPDATE uploads SET last_seen = '2000-01-01'").run()
    expect((await call('POST', '/api/dev/sweep-uploads')).status).toBe(404)
    const deployed = { ...env, DEV_AUTO_SIGN_IN: 'ada@tack.test' } as Env
    const run = (host: string) => worker.fetch(new Request(`https://${host}/api/dev/sweep-uploads`, { method: 'POST' }) as Request<unknown, IncomingRequestCfProperties>, deployed)
    expect((await run('tack.example.com')).status).toBe(401)
    expect(await exists(body.url!)).toBe(true)
    expect(await (await run('localhost')).json()).toEqual({ deleted: [body.url!.split('/').pop()] })
    expect(await exists(body.url!)).toBe(false)
  })
})

describe('GitHub webhook', () => {
  // A pull_request delivery as GitHub sends it, signed with the secret unless told otherwise.
  const pullRequest = (action: string, pr: Record<string, unknown> = {}) => ({
    action,
    pull_request: {
      number: 42,
      title: 'Fix login',
      body: null,
      html_url: 'https://github.com/Reuzehagel/Tack/pull/42',
      state: 'open',
      merged: false,
      user: { login: 'octocat' },
      head: { ref: 'main' },
      ...pr,
    },
    repository: { full_name: 'Reuzehagel/Tack' },
  })
  async function deliver(payload: unknown, { event = 'pull_request', secret = HOOK_SECRET as string | null, sign = (text: string) => text } = {}) {
    const text = JSON.stringify(payload)
    const headers = new Headers({ 'content-type': 'application/json', 'x-github-event': event })
    if (secret !== null) headers.set('x-hub-signature-256', `sha256=${createHmac('sha256', secret).update(sign(text)).digest('hex')}`)
    const response = await worker.fetch(new Request('https://tack.test/api/github/webhook', { method: 'POST', headers, body: text }) as Request<unknown, IncomingRequestCfProperties>, env)
    const answer = await response.text()
    return { status: response.status, body: answer ? JSON.parse(answer) : null }
  }
  const pullRequests = async (issue: number) => (await call('GET', `/api/issues/${issue}/pull-requests`)).body as { number: number; state: string }[]

  test('a delivery needs the signature of its exact bytes under the secret, and no session', async () => {
    await newIssue()
    const payload = pullRequest('opened', { title: 'Fix TCK-1' })
    expect(await deliver(payload, { secret: null })).toMatchObject({ status: 401, body: { error: expect.any(String) } })
    expect((await deliver(payload, { secret: 'wrong-secret' })).status).toBe(401)
    expect((await deliver(payload, { sign: (text) => `${text} ` })).status).toBe(401)
    expect(await pullRequests(1)).toEqual([])
    expect(await deliver(payload)).toMatchObject({ status: 200, body: { linked: 1, done: 0 } })
    expect(await pullRequests(1)).toEqual([
      { repo: 'Reuzehagel/Tack', number: 42, title: 'Fix TCK-1', url: 'https://github.com/Reuzehagel/Tack/pull/42', state: 'open', author: 'octocat' },
    ])
  })

  test('without the secret set, every delivery is refused', async () => {
    const answer = await worker.fetch(
      new Request('https://tack.test/api/github/webhook', { method: 'POST', body: '{}' }) as Request<unknown, IncomingRequestCfProperties>,
      { ...env, GITHUB_WEBHOOK_SECRET: '' },
    )
    expect(answer.status).toBe(503)
  })

  test('a ping, another event, an ignored action and an unreadable body change nothing', async () => {
    await newIssue()
    expect((await deliver({ zen: 'Keep it simple.' }, { event: 'ping' })).status).toBe(204)
    expect((await deliver(pullRequest('opened', { title: 'TCK-1' }), { event: 'issues' })).status).toBe(204)
    expect((await deliver(pullRequest('synchronize', { title: 'TCK-1' }))).status).toBe(204)
    expect(await deliver(pullRequest('opened', { title: 'TCK-1', html_url: 'javascript:alert(1)' }))).toMatchObject({ status: 400, body: { error: expect.any(String) } })
    expect(await rows('SELECT * FROM pull_requests')).toEqual([])
  })

  test('the keys in its title, body and branch link it, an old key included, and an edit relinks it', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue()
    await newIssue()
    await newIssue()
    // TCK-3 moves to WEB as WEB-1; its old key still finds it.
    await call('PATCH', '/api/issues/3', { projectId: 2 })
    const opened = await deliver(pullRequest('opened', { title: 'Fix tck-1', body: 'Also TCK-3, not TCK-12 or OPS-1', head: { ref: 'tck-2-login' } }))
    expect(opened.body).toEqual({ linked: 3, done: 0 })
    expect((await pullRequests(3)).map((pr) => pr.number)).toEqual([42])

    await deliver(pullRequest('edited', { title: 'Fix TCK-2', head: { ref: 'main' } }))
    expect(await pullRequests(1)).toEqual([])
    expect((await pullRequests(2)).map((pr) => pr.number)).toEqual([42])
    expect(await rows('SELECT count(*) AS n FROM pull_requests')).toEqual([{ n: 1 }])
  })

  test('merging moves each issue it mentions to Done, records it and tells the assignee, once', async () => {
    await newIssue({ assigneeId: 'grace', status: 'in-progress' })
    await newIssue({ status: 'canceled' })
    await newIssue({ status: 'done' })
    const payload = pullRequest('closed', { title: 'TCK-1 TCK-2 TCK-3', state: 'closed', merged: true })
    expect((await deliver(payload)).body).toEqual({ linked: 3, done: 1 })
    expect((await call('GET', '/api/issues')).body.issues.map((issue: { status: string }) => issue.status)).toEqual(['done', 'canceled', 'done'])
    expect(await pullRequests(1)).toMatchObject([{ state: 'merged' }])

    const merged = (await activity(1)).at(-1)!
    expect(merged).toMatchObject({ kind: 'pr-merged', userId: null, from: 'in-progress', to: { repo: 'Reuzehagel/Tack', number: 42, title: 'TCK-1 TCK-2 TCK-3', url: 'https://github.com/Reuzehagel/Tack/pull/42' } })
    expect(await notifications(merged.id)).toEqual([{ who: 'grace', reason: 'activity' }])

    // GitHub redelivers: nothing moves or is recorded twice. Closing without merging moves nothing either.
    expect((await deliver(payload)).body).toEqual({ linked: 3, done: 0 })
    await call('PATCH', '/api/issues/1', { status: 'todo' })
    expect((await deliver(pullRequest('closed', { title: 'TCK-1', state: 'closed', merged: false }))).body).toEqual({ linked: 1, done: 0 })
    expect((await activity(1)).filter((event) => event.kind === 'pr-merged')).toHaveLength(1)
  })
})
