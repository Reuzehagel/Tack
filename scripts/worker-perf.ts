// pnpm perf <data | contract | load> [--url <address>]: the load test, its local data and its contract lock (perf/README.md).
// data: this checkout's local database rebuilt as migrations plus perf/data.sql (stop the server first).
// contract: every request in requests() against a running production build, its status, key headers and body checked
// against perf/contract.json; recorded only when that file doesn't exist, so a change that alters an answer fails.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { SESSION_COOKIE, createSession } from '../worker/auth.ts'

const DATABASE_ID = '16321210-59cf-438e-8e48-14ad343ca3ef'
const contractFile = 'perf/contract.json'
const args = process.argv.slice(2)
const url = (args.includes('--url') && args[args.indexOf('--url') + 1]) || 'http://127.0.0.1:5174'

const secret = () => {
  const found = existsSync('.dev.vars') && /^SESSION_SECRET=(.*)$/m.exec(readFileSync('.dev.vars', 'utf8'))?.[1]?.trim()
  if (!found) throw new Error('No SESSION_SECRET in .dev.vars: run pnpm dev-login')
  return found
}

// Who asks: people by cookie, agents by token (perf/data.sql's local test tokens), nobody, and a forged one of each.
async function auths() {
  const cookie = async (id: string) => ({ cookie: `${SESSION_COOKIE}=${await createSession(id, 0, secret(), Date.UTC(2026, 11, 1), 3650)}` })
  return {
    ada: await cookie('ada'),
    grace: await cookie('grace'),
    claude: { authorization: 'Bearer tack_perfloadtest_agent_one' },
    none: {},
    badToken: { authorization: 'Bearer tack_not_a_token' },
    badCookie: { cookie: `${SESSION_COOKIE}=ada.0.9999999999.forged` },
  } satisfies Record<string, Record<string, string>>
}
type Who = keyof Awaited<ReturnType<typeof auths>>

// The hot reads (perf/README.md), each as several users, without auth and with bad input. GET only: the load test
// never writes, so /api/inbox goes without ?today=, which records due events.
function requests(): [Who, string][] {
  const list: [Who, string][] = []
  const everyone: Who[] = ['ada', 'grace', 'claude', 'none', 'badToken', 'badCookie']
  for (const path of [
    '/api/session',
    '/api/issues',
    '/api/inbox',
    '/api/questions',
    '/api/questions?askedOf=me',
    '/api/documents',
    '/api/pull-requests',
  ])
    for (const who of everyone) list.push([who, path])
  for (let n = 1; n <= 2000; n++) {
    const who: Who = n % 100 === 0 ? 'claude' : n % 50 === 0 ? 'grace' : 'ada'
    list.push([who, `/api/issues/${n}`], [who, `/api/issues/${n}/activity`])
    if (n % 5 === 1) list.push([who, `/api/issues/${n}/pull-requests`], [who, `/api/issues/${n}/commits`])
  }
  for (const n of [1, 7, 60, 61]) list.push(['ada', `/api/documents/${n}`])
  for (const path of [
    '/api/issues/0',
    '/api/issues/2001',
    '/api/issues/abc',
    '/api/issues/-1',
    '/api/issues/1.5',
    '/api/issues/2001/activity',
    '/api/issues/abc/activity',
    '/api/issues/2001/pull-requests',
    '/api/documents/0',
    '/api/documents/abc',
    '/api/inbox?today=yesterday',
    '/api/inbox?today=2026-13-45',
    '/api/questions?issue=abc',
    '/api/questions?askedOf=nobody',
  ])
    list.push(['ada', path], ['none', path])
  return list
}

// Object keys sorted, so a change that only reorders a JSON object's keys still passes; array order is kept.
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
        )
      : value

async function answer(headers: Record<string, string>, path: string) {
  const response = await fetch(url + path, { headers })
  const text = await response.text()
  let body = text
  try {
    body = JSON.stringify(canonical(JSON.parse(text)))
  } catch {}
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    cacheControl: response.headers.get('cache-control'),
    setCookie: response.headers.has('set-cookie'),
    body: createHash('sha256').update(body).digest('hex'),
  }
}

async function contract() {
  const as = await auths()
  const list = requests()
  const results: Record<string, Awaited<ReturnType<typeof answer>>> = {}
  // Eight at a time: enough to finish in seconds, few enough not to be the load.
  for (let start = 0; start < list.length; start += 8) {
    const batch = list.slice(start, start + 8)
    const answers = await Promise.all(batch.map(([who, path]) => answer(as[who], path)))
    batch.forEach(([who, path], index) => (results[`${who} GET ${path}`] = answers[index]!))
  }
  if (!existsSync(contractFile)) {
    writeFileSync(contractFile, `${JSON.stringify(results, null, 1)}\n`)
    console.log(`Recorded ${list.length} answers in ${contractFile}. Never record again: a failing check means the change is wrong.`)
    return
  }
  const locked = JSON.parse(readFileSync(contractFile, 'utf8')) as typeof results
  const broken = Object.keys({ ...locked, ...results }).filter((key) => JSON.stringify(locked[key]) !== JSON.stringify(results[key]))
  for (const key of broken.slice(0, 20)) console.error(`${key}\n  locked: ${JSON.stringify(locked[key])}\n  now:    ${JSON.stringify(results[key])}`)
  if (broken.length) {
    console.error(`${broken.length} of ${list.length} answers differ from ${contractFile}`)
    process.exit(1)
  }
  console.log(`All ${list.length} answers match ${contractFile}`)
}

// k6 on perf/load.js, signed in as perf/data.sql's people and agent; the numbers go in perf/results/<label>-<mode>.json.
async function load() {
  mkdirSync('perf/results', { recursive: true })
  const as = await auths()
  const flag = (name: string, fallback: string) => (args.includes(name) && args[args.indexOf(name) + 1]) || fallback
  const mode = flag('--mode', 'each')
  const env = {
    BASE: url,
    MODE: mode,
    SECONDS: flag('--seconds', '40'),
    OUT: `perf/results/${args[1] ?? 'last'}-${mode}.json`,
    ADA_COOKIE: as.ada.cookie.split('=')[1]!,
    GRACE_COOKIE: as.grace.cookie.split('=')[1]!,
    AGENT_TOKEN: as.claude.authorization.slice(7),
  }
  execFileSync('k6', ['run', '--quiet', ...Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]), 'perf/load.js'], {
    stdio: 'inherit',
  })
}

function data() {
  rmSync('.cloudflare/state/v3/d1', { recursive: true, force: true })
  const cf = (dir: string, table: string) =>
    execFileSync('pnpm', ['exec', 'cf', 'd1', 'migrations', 'apply', DATABASE_ID, '--local', '--dir', dir, '--table', table], {
      stdio: 'inherit',
      shell: true,
    })
  cf('migrations', 'd1_migrations')
  cf('perf', 'd1_perf')
}

const commands: Record<string, () => unknown> = { data, contract, load }
const command = commands[args[0] ?? '']
if (!command) {
  console.error('Usage: pnpm perf <data | contract | load [label] [--mode each|together] [--seconds n]> [--url <address>]')
  process.exit(1)
}
await command()
