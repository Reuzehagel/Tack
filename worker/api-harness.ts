// The Worker's routes against a database with every migration applied, shared by the worker/api-*.test.ts files; the
// Worker's fetch runs here in Node with the bindings, and every test starts from the same three people. By default the
// bindings are the self-hosted server's (server/platform.ts: node:sqlite, a folder, an in-memory limit), in this process,
// so a file runs in about a quarter of the time. TACK_HARNESS=workerd puts them on Miniflare, the engine `cf dev` runs,
// as on Cloudflare: `pnpm test:workerd`, which `pnpm check` runs (and so the deploy, unless the gate stamp covers the tree). Each test file gets its own bindings, so
// the files run in parallel.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Miniflare } from 'miniflare'
import { afterAll, afterEach, beforeAll, beforeEach, expect } from 'vitest'
import { SESSION_COOKIE, createSession, hashPassword } from './auth'
import worker from './index'
import { type Part, heldParts, mergeParts, partsHeader } from './issue-parts'
import { issueRoutes } from './routes/issues'
import type { Context } from './routes/table'
import { baseHeader } from './text-version'
import { bucket, d1, limiter, migrate } from '../server/platform'

export const SECRET = 'test-secret'
export const HOOK_SECRET = 'hook-secret'
export const PASSWORD = 'correct horse battery staple'
export const passwordHash = hashPassword(PASSWORD)
export let env: Env
// The database without pauseAt's hold, for inStep.
let plain: D1Database
// D1's exec, which server/platform.ts leaves out because the Worker never calls it.
let exec: (sql: string) => Promise<unknown>
let mf: Miniflare | undefined
let uploads: string | undefined

// A migration's statements, as `cf d1 migrations apply` runs them. D1's exec takes one statement per line, so a
// statement ends at a ';' that ends a line, and a trigger at its END;.
export function statements(sql: string) {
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

const secrets = { SESSION_SECRET: SECRET, GITHUB_WEBHOOK_SECRET: HOOK_SECRET, DEV_AUTO_SIGN_IN: '' }
const migrations = join(import.meta.dirname, '../migrations')

beforeAll(async () => {
  if (process.env.TACK_HARNESS !== 'workerd') {
    const db = new DatabaseSync(':memory:')
    migrate(db, migrations)
    uploads = mkdtempSync(join(tmpdir(), 'tack-test-uploads-'))
    plain = d1(db) as unknown as D1Database
    env = {
      DB: pausable(plain),
      LOGIN_LIMIT: limiter({ limit: 5, period: 60 }),
      UPLOADS: bucket(uploads),
      ...secrets,
    } as unknown as Env
    exec = async (sql) => db.exec(sql)
    return
  }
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
  plain = bindings.DB
  env = { ...bindings, DB: pausable(bindings.DB), ...secrets } as Env
  exec = (sql) => bindings.DB.exec(sql)
  for (const file of readdirSync(migrations).sort()) {
    await env.DB.batch(statements(readFileSync(join(migrations, file), 'utf8')).map((sql) => env.DB.prepare(sql)))
  }
})

// A test's hold on the next statement prepared whose SQL matches: `reached` resolves when a request gets to running it,
// and it runs only once the test calls `release()`, so another request can run in between, as two would on D1.
type Pause = { match: RegExp; arrive: () => void; gate: Promise<void> }
const pauses: Pause[] = []
export function pauseAt(match: RegExp) {
  let arrive!: () => void
  let release!: () => void
  const reached = new Promise<void>((resolve) => (arrive = resolve))
  pauses.push({ match, arrive, gate: new Promise((resolve) => (release = resolve)) })
  return { reached, release }
}

// The bindings' D1 with pauseAt's hold; a statement no pause matches is D1's own.
function pausable(db: D1Database): D1Database {
  const held = new WeakMap<object, { statement: D1PreparedStatement; wait: () => Promise<void> }>()
  const hold = (statement: D1PreparedStatement, pause: Pause): D1PreparedStatement => {
    const wait = () => (pause.arrive(), pause.gate)
    const wrapped = {
      bind: (...values: unknown[]) => hold(statement.bind(...values), pause),
      first: async (column?: string) => (await wait(), statement.first(column!)),
      run: async () => (await wait(), statement.run()),
      all: async () => (await wait(), statement.all()),
    } as unknown as D1PreparedStatement
    held.set(wrapped, { statement, wait })
    return wrapped
  }
  return {
    prepare: (sql: string) => {
      const at = pauses.findIndex((pause) => pause.match.test(sql))
      return at === -1 ? db.prepare(sql) : hold(db.prepare(sql), pauses.splice(at, 1)[0]!)
    },
    batch: async (list: D1PreparedStatement[]) => {
      for (const statement of list) await held.get(statement)?.wait()
      return db.batch(list.map((statement) => held.get(statement)?.statement ?? statement))
    },
  } as D1Database
}

afterAll(async () => {
  await mf?.dispose()
  if (uploads) rmSync(uploads, { recursive: true, force: true })
})

// Every test starts from the same three people, Ada the only one who can sign in, and the Tack project. The reset is one
// exec, not a batch: Miniflare's D1 takes about 1 ms for each statement in a batch, and 3 ms for an exec of them all.
let reset: string | undefined
beforeEach(async () => {
  await background()
  reset ??= [
    ...(
      await env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'",
      ).all<{ name: string }>()
    ).results.map(({ name }) => `DELETE FROM ${name};`),
    'DELETE FROM sqlite_sequence;',
    "INSERT INTO users (id, email, name) VALUES ('grace', 'grace@tack.test', 'Grace Hopper'), ('alan', 'alan@tack.test', 'Alan Turing');",
    // Migration 0013's first project, which issues without one go to.
    "INSERT INTO projects (id, name, key) VALUES (1, 'Tack', 'TCK');",
  ].join('\n')
  await exec(reset)
  await env.DB.prepare("INSERT INTO users (id, email, name, password_hash, is_admin) VALUES ('ada', 'ada@tack.test', 'Ada Lovelace', ?, 1)")
    .bind(await passwordHash)
    .run()
})

export type Answer = { status: number; body: any; headers: Headers }

// The cookie a person would get by signing in now, at their current session version.
export async function signedIn(as: string) {
  const user = await env.DB.prepare('SELECT session_version AS version FROM users WHERE id = ?').bind(as).first<{ version: number }>()
  return `${SESSION_COOKIE}=${await createSession(as, user?.version ?? 0, SECRET)}`
}

export const cookieFrom = (answer: Answer) => answer.headers.get('set-cookie')!.split(';')[0]!

// What the Worker hands ctx.waitUntil (agent webhooks); `background()` waits for it.
const waiting: Promise<unknown>[] = []
const context = { waitUntil: (promise: Promise<unknown>) => waiting.push(promise), passThroughOnException() {} } as unknown as ExecutionContext
export const background = () => Promise.all(waiting.splice(0))

// Calls the Worker as a signed-in person (or nobody, with as: null), the way the app does.
export async function call(
  method: string,
  path: string,
  body?: unknown,
  { as = 'ada' as string | null, cookie = '', ip = '', base = '', parts = '' } = {},
): Promise<Answer> {
  const headers = new Headers({ 'content-type': 'application/json' })
  const session = cookie || (as && (await signedIn(as)))
  if (session) headers.set('cookie', session)
  if (ip) headers.set('cf-connecting-ip', ip)
  if (base) headers.set(baseHeader, base)
  if (parts) headers.set(partsHeader, parts)
  const request = new Request(`https://tack.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  // An incoming request carries Cloudflare's cf properties; the Worker reads none of them.
  const response = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env, context)
  const text = await response.text()
  // A test that breaks the database to see a 500 mends it before it ends.
  if (method !== 'GET' && response.status !== 500) await inStep()
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers }
}

// A tab that has kept its parts since the file's first call shows what a full load says, after every write and test: a
// write that misses its part's version (migration 0044) would leave tabs an old issue with nothing to show it.
type Kept = Part<{ number: number }>[]
let kept: Kept = []
let turn = Promise.resolve()
export const inStep = () => (turn = turn.catch(() => undefined).then(compare))
afterEach(inStep)
async function compare() {
  const list = issueRoutes.find(([method, path]) => method === 'GET' && path === '/api/issues')![2]
  // Both loads in one batch: no other call writes between them, and Miniflare is asked once.
  const batches: { statements: D1PreparedStatement[]; answer: (results: D1Result[]) => void }[] = []
  const batch = (statements: D1PreparedStatement[]) =>
    new Promise<D1Result[]>((answer, fail) => {
      batches.push({ statements, answer })
      if (batches.length < 2) return
      const [first, second] = batches as [(typeof batches)[0], (typeof batches)[0]]
      plain.batch([...first.statements, ...second.statements]).then((results) => {
        first.answer(results.slice(0, first.statements.length))
        second.answer(results.slice(first.statements.length))
      }, fail)
    })
  const load = async (headers: Record<string, string>) => {
    const request = new Request('https://tack.test/api/issues', { headers })
    const db = { prepare: (sql: string) => plain.prepare(sql), batch }
    return (await list({ request, db } as unknown as Context)).json() as Promise<any>
  }
  const [{ parts }, { issues }] = await Promise.all([load({ [partsHeader]: heldParts(kept) }), load({})])
  kept = mergeParts(kept, parts) as Kept
  expect(
    kept.flatMap((part) => part.issues),
    'the parts a tab kept, against a full load',
  ).toEqual(issues)
}

// Runs a burst of calls against LOGIN_LIMIT and returns its answers. Miniflare's limit counts in windows that start on the
// clock minute, so a burst that straddles one starts counting again halfway; then it runs the burst again with a fresh
// `run` number for the burst to key its limit by, until one fits in a minute.
export async function inOneMinute(burst: (run: number) => Promise<Answer[]>) {
  for (let run = 0; ; run++) {
    const minute = Math.floor(Date.now() / 60_000)
    const answers = await burst(run)
    if (Math.floor(Date.now() / 60_000) === minute) return answers
  }
}

export const rows = async (sql: string, ...params: unknown[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results

export const notifications = (eventId?: number) =>
  rows(
    `SELECT user_id AS who, reason FROM notifications ${eventId ? 'WHERE event_id = ?' : ''} ORDER BY event_id, user_id`,
    ...(eventId ? [eventId] : []),
  )

export async function newIssue(fields: Record<string, unknown> = {}, as = 'ada') {
  const created = await call('POST', '/api/issues', { title: 'An issue', status: 'todo', priority: 'none', ...fields }, { as })
  expect(created.status).toBe(201)
  return created.body as {
    number: number
    key: string
    projectId: number
    labels: string[]
    documents: number[]
    assigneeId: string | null
    dueDate: string | null
  }
}

export async function comment(issue: number, body: string, { as = 'ada', parentId }: { as?: string; parentId?: number } = {}) {
  const created = await call('POST', `/api/issues/${issue}/comments`, { body, parentId }, { as })
  expect(created.status).toBe(201)
  return created.body as { id: number; mentions: string[]; parentId: number | null }
}

export const activity = async (issue: number) =>
  (await call('GET', `/api/issues/${issue}/activity`)).body as { id: number; kind: string; from: unknown; to: unknown }[]
