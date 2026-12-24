// pnpm smoke: opens the built app in headless Edge or Chrome and does what once lost people's text, then opens every
// page at 1280 and 390 wide, for script errors and sideways scrolling. The gate's tests run without a browser, and
// passed while the app had 17 serious bugs in it (TCK-306).
// It builds this checkout and serves it as self-hosted Tack (server/node.ts) on a free port, with the migrations and
// the sample data in a temporary folder, so it touches no dev server and no local database. `pnpm merge` runs it on
// the merged result. A pass stamps the tree (scripts/gate-stamp.ts), so the merge after a dry run skips it.
import { type ChildProcess, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { hashPassword } from '../worker/auth.ts'
import { cfBin } from './cloudflare.ts'
import { diskTree, stamp } from './gate-stamp.ts'
import { open } from './shots.ts'

type Page = Awaited<ReturnType<typeof open>>
export type Check = [name: string, run: () => Promise<void>]

// Runs checks one after another and answers a line for each that failed. One still going after `limit` ms may hold the
// page, so it ends the list, and the checks after it fail as not run.
export async function runChecks(checks: Check[], limit: number, log: (line: string) => void) {
  const problems: string[] = []
  for (const [i, [name, run]] of checks.entries()) {
    const started = Date.now()
    const timer = new AbortController()
    const late = sleep(limit, 'late' as const, { signal: timer.signal })
    late.catch(() => {})
    let problem = ''
    let stuck = false
    try {
      stuck = (await Promise.race([run(), late])) === 'late'
      if (stuck) problem = `still going after ${limit / 1000} s`
    } catch (error) {
      problem = (error as Error).message
    }
    timer.abort()
    log(`${problem ? 'FAILED' : 'ok    '} ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)${problem ? `: ${problem}` : ''}`)
    if (problem) problems.push(`${name}: ${problem}`)
    if (!stuck) continue
    const rest = checks.slice(i + 1).map(([skipped]) => `${skipped}: not run, after the one that hung`)
    for (const line of rest) log(`FAILED ${line}`)
    return [...problems, ...rest]
  }
  return problems
}

// `/projects/tck` stands for a project's page, `/nope` for a page that isn't there.
const paths = [
  '/issues',
  '/issues/tck-1',
  '/my-issues',
  '/inbox',
  '/reviews',
  '/documents',
  '/projects/tck',
  '/settings',
  '/settings/security',
  '/settings/preferences',
  '/settings/members',
  '/settings/labels',
  '/settings/agents',
  '/settings/github',
  '/settings/export',
  '/settings/design-system',
  '/nope',
]

function pageChecks(page: Page, base: string, width: number): Check[] {
  return paths.map((path) => [
    `${path} at ${width}`,
    async () => {
      await page.goto(base + path, 300, 10_000)
      const errors = await page.evaluate<string[]>('window.smokeErrors')
      if (errors.length) throw new Error(`errors on the page: ${errors.join(' | ')}`)
      const wide = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth')
      if (wide > 0) throw new Error(`scrolls sideways by ${wide}px`)
    },
  ])
}

type Issue = { key: string; number: number; title: string; description: string }

function behaviourChecks(page: Page, base: string, cookie: string): Check[] {
  const api = async <T>(method: string, path: string, body?: object) => {
    const response = await fetch(base + path, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`)
    return (await response.json()) as T
  }
  const make = (title: string, more: object = {}) => api<Issue>('POST', '/api/issues', { title, status: 'todo', priority: 'none', ...more })
  const read = (issue: Issue) => api<Issue>('GET', `/api/issues/${issue.number}`)
  const pathOf = (issue: Issue) => `/issues/${issue.key.toLowerCase()}`
  const visit = (issue: Issue) => page.goto(base + pathOf(issue), 300, 10_000)
  const blur = () => page.evaluate('document.activeElement.blur()')
  const same = (what: string, got: unknown, wanted: unknown) => {
    if (got !== wanted) throw new Error(`${what} is ${JSON.stringify(got)}, not ${JSON.stringify(wanted)}`)
  }
  // A save has five seconds to arrive. What must not be saved is read after `quiet`, longer than a save takes.
  const saved = async (what: string, get: () => Promise<boolean>) => {
    for (const started = Date.now(); !(await get()); await sleep(100)) {
      if (Date.now() - started > 5000) throw new Error(`${what} wasn't saved`)
    }
  }
  const quiet = () => page.sleep(1200)
  const description = '[aria-label=Description]'

  return [
    [
      'a table survives a click in the description (TCK-229)',
      async () => {
        const text = 'Results\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nUse <Dialog> now'
        const issue = await make('Table', { description: text })
        await visit(issue)
        await page.waitFor(`document.querySelector('${description} table')`)
        await page.click(description)
        await blur()
        await quiet()
        same('the description', (await read(issue)).description, text)
      },
    ],
    [
      'Back keeps a typed title on its own issue (TCK-230)',
      async () => {
        const parent = await make('Smoke parent')
        const child = await make('Smoke child', { parentNumber: parent.number })
        await visit(parent)
        await page.click(`main a[href="${pathOf(child)}"]`)
        await page.waitFor(`document.querySelector('textarea[aria-label=Title]')?.value === 'Smoke child'`)
        await page.click('textarea[aria-label=Title]')
        await page.type(' new')
        await page.evaluate('history.back()')
        await saved('the new title', async () => (await read(child)).title.includes('new'))
        await quiet()
        same("the parent's title", (await read(parent)).title, 'Smoke parent')
      },
    ],
    [
      "focus alone doesn't undo someone else's edit (TCK-231)",
      async () => {
        const issue = await make('Focus', { description: 'v1' })
        await visit(issue)
        await page.click(description)
        await api('PATCH', `/api/issues/${issue.number}`, { description: 'v2 from an agent' })
        await quiet()
        await blur()
        await quiet()
        same('the description', (await read(issue)).description, 'v2 from an agent')
      },
    ],
    [
      'typing in a description saves',
      async () => {
        const issue = await make('Typing', { description: 'start' })
        await visit(issue)
        await page.click(description)
        await page.type(' typed')
        await blur()
        await saved('the typed text', async () => {
          const { description: now } = await read(issue)
          return now.includes('start') && now.includes('typed')
        })
      },
    ],
    [
      'J under an open picker stays on the issue (TCK-256)',
      async () => {
        const issue = await make('Picker')
        await visit(issue)
        await page.click({ text: 'Due date', within: 'main aside' })
        await page.waitFor(`document.querySelector('[data-slot=popover-content] button')`)
        await page.evaluate(`document.querySelector('[data-slot=popover-content] button').focus()`)
        await page.key('j')
        await quiet()
        same('the page', await page.evaluate('location.pathname'), pathOf(issue))
      },
    ],
    [
      'a comment posts',
      async () => {
        const issue = await make('Comment')
        await visit(issue)
        await page.click('textarea[aria-label=Comment]')
        await page.type('hello there')
        await page.click({ text: 'Post comment' })
        await saved('the comment', async () =>
          (await api<{ body?: string }[]>('GET', `/api/issues/${issue.number}/activity`)).some((event) => event.body === 'hello there'),
        )
      },
    ],
  ]
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = createServer()
    probe.once('error', fail)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number }
      probe.close(() => done(port))
    })
  })

// Collects what a child prints, to show only when something fails.
function start(args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  const run = { child, output: '', ended: new Promise<number | null>((done) => child.once('close', done)) }
  child.stdout.on('data', (chunk) => (run.output += chunk))
  child.stderr.on('data', (chunk) => (run.output += chunk))
  return run
}

const root = resolve(import.meta.dirname, '..')
const CHECK_LIMIT = 30_000

async function smoke() {
  const began = Date.now()
  const seconds = () => `${((Date.now() - began) / 1000).toFixed(0)}s`
  const data = mkdtempSync(join(tmpdir(), 'tack-smoke-'))
  const pages: Page[] = []
  let server: { child: ChildProcess; output: string; ended: Promise<number | null> } | undefined
  try {
    const build = start([cfBin, 'build'])
    if ((await build.ended) !== 0) throw new Error(`the build fails:\n${build.output}`)
    console.log(`built (${seconds()})`)

    const port = await freePort()
    const base = `http://127.0.0.1:${port}`
    server = start(['server/node.ts'], { DATA_DIR: data, PORT: String(port), HOST: '127.0.0.1' })
    let ended = false
    void server.ended.then(() => (ended = true))
    for (const waiting = Date.now(); !(await fetch(`${base}/api/health`).catch(() => undefined))?.ok; await sleep(100)) {
      if (ended || Date.now() - waiting > 20_000) throw new Error(`the server doesn't answer:\n${server.output}`)
    }

    // The sample data, and a password for its admin, as pnpm db:seed and pnpm dev-login do for the local database.
    const password = randomBytes(12).toString('base64url')
    const db = new DatabaseSync(join(data, 'tack.db'), { timeout: 5000 })
    try {
      const seeds = join(root, 'db/seed')
      for (const file of readdirSync(seeds).sort()) db.exec(readFileSync(join(seeds, file), 'utf8'))
      db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(await hashPassword(password), 'ada@tack.test')
    } finally {
      db.close()
    }
    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'ada@tack.test', password }),
    })
    const cookie = login.headers.getSetCookie()[0]?.split(';')[0]
    if (!login.ok || !cookie) throw new Error(`signing in answered ${login.status}: ${await login.text()}`)

    const browser = async (width: number) => {
      const page = await open({ width, scale: 1 })
      pages.push(page)
      const [name, value] = cookie.split(/=(.*)/s)
      await page.send('Network.setCookie', { name, value, url: base, httpOnly: true, sameSite: 'Strict' })
      await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.smokeErrors = []
          addEventListener('error', (e) => smokeErrors.push(e.message))
          addEventListener('unhandledrejection', (e) => smokeErrors.push('unhandled: ' + e.reason))
          const print = console.error
          console.error = (...args) => { smokeErrors.push(args.map(String).join(' ').slice(0, 200)); print(...args) }`,
      })
      return page
    }
    const typing = await browser(1280)
    // A blank app fails here at once, instead of on every page below.
    await typing.goto(`${base}/issues`, 0, 20_000).catch(async (error: Error) => {
      const errors = await typing.evaluate<string[]>('window.smokeErrors ?? []')
      throw new Error(`the app doesn't open: ${errors.join(' | ') || error.message}`)
    })
    const [wide, narrow] = [await browser(1280), await browser(390)]
    const problems = await Promise.all(
      [behaviourChecks(typing, base, cookie), pageChecks(wide, base, 1280), pageChecks(narrow, base, 390)].map((checks) =>
        runChecks(checks, CHECK_LIMIT, console.log),
      ),
    )
    if (problems.flat().length) throw new Error(`${problems.flat().length} failed:\n${problems.flat().join('\n')}`)
    console.log(`smoke: ok (${seconds()})`)
  } finally {
    await Promise.allSettled(pages.map((page) => page.close()))
    server?.child.kill()
    await server?.ended
    rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}

if (import.meta.main) {
  const tree = diskTree(root)
  try {
    await smoke()
    // A file edited meanwhile means the build may not be of the tree read before it.
    if (diskTree(root) === tree) stamp(root, 'smoke', tree)
  } catch (error) {
    console.error(`smoke: FAILED, ${(error as Error).message}`)
    process.exitCode = 1
  }
}
