// pnpm fake-github <command>: plays GitHub against the local dev server, so pull requests, reviews, checks and commits
// can be tried without a real repository. Each command sends the signed webhook delivery GitHub would send to
// POST /api/github/webhook, so the same parsers, storage, status moves and activity run as in production. Pull
// requests live in a fake repository, tack-dev/fake; their state is read back from the local database.
//
//   pnpm fake-github open TCK-1 [TCK-2 …] [--draft] [--mine] [--title "Fix the login"] [--mention TCK-3,TCK-4]
//   pnpm fake-github ready <number>              out of draft, ready for review
//   pnpm fake-github draft <number>              back to draft
//   pnpm fake-github review <number> approve|changes|comment|dismiss [--bot|--mine|--as <login>]
//                                                as grace-dev, claude[bot], you, or anyone (--bot or a [bot] login sends user type Bot)
//   pnpm fake-github checks <number> pass|fail|running [--name lint]
//                                                one check, "test" unless named: run it again with other names for more
//   pnpm fake-github merge <number>
//   pnpm fake-github close <number>
//   pnpm fake-github push TCK-1 "Fix the redirect" [--branch]
//                                                to main with the key in the message, or --branch: to tck-1-fix-the-redirect without it
//   pnpm fake-github app [--remove]              a fake GitHub App, installed on 17 repositories
//   pnpm fake-github serve [--port 5299]         GitHub's API for the app's writes: Squash and merge on the issue page
//
// The keys after open go in its title, so it moves those issues; --mention puts more in its description with no closing
// word, so it only mentions them, and their status stays. --mine opens it as you (the dev user, Ada): it links Ada to a fake GitHub account first, so it shows under Reviews →
// Created. `app` fills Settings → GitHub without making a real app; it only writes the local database, so it works
// without the dev server. `serve` answers the API calls the fake app makes (an installation token, a merge) and sends
// the merged delivery as GitHub would; it refuses a merge while a check on the head commit fails, as branch protection
// would. It needs `app` and GITHUB_API_URL in .dev.vars, which it adds. The dev server's address is this checkout's (`pnpm worktree:setup` port, else 5173) unless
// TACK_URL says otherwise.
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { querySql, runSql } from './d1.ts'
import { devUrl } from './dev-port.ts'

const REPO = 'tack-dev/fake'
const repository = { full_name: REPO, id: 1 }
const url = devUrl()
// The words that aren't flags, nor the value after --title, --as, --mention or --name.
const [command, ...rest] = process.argv
  .slice(2)
  .filter((arg, index, args) => !arg.startsWith('--') && !['--title', '--as', '--mention', '--name', '--port'].includes(args[index - 1]!))
const flag = (name: string) => process.argv.includes(`--${name}`)
const option = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? undefined : process.argv[at + 1]
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

// The dev server checks deliveries against GITHUB_WEBHOOK_SECRET in .dev.vars. Without one, add it; the server reads
// .dev.vars only when it starts.
function secret() {
  const vars = existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : ''
  const found = vars.match(/^GITHUB_WEBHOOK_SECRET=(.+)$/m)?.[1]
  if (found) return found
  appendFileSync('.dev.vars', `${vars && !vars.endsWith('\n') ? '\n' : ''}GITHUB_WEBHOOK_SECRET=${randomBytes(32).toString('base64url')}\n`)
  fail('Added GITHUB_WEBHOOK_SECRET to .dev.vars. Restart the dev server (pnpm dev), then run this again.')
}

// A dev server just started (preview_start, pnpm dev) refuses connections for a while: retry those for a minute.
async function post(path: string, init: RequestInit) {
  const until = Date.now() + 60_000
  for (let waited = false; ; waited = true) {
    try {
      return await fetch(`${url}${path}`, init)
    } catch {
      if (Date.now() > until) fail(`Nothing answered at ${url} for a minute. Start the dev server (pnpm dev), or set TACK_URL to its address.`)
      if (!waited) console.log(`waiting for the dev server at ${url}…`)
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
  }
}

async function deliver(event: string, payload: unknown) {
  const body = JSON.stringify(payload)
  const response = await post('/api/github/webhook', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': event,
      'x-hub-signature-256': `sha256=${createHmac('sha256', secret()).update(body).digest('hex')}`,
    },
    body,
  })
  if (response.status === 401) fail('The dev server refused the signature. Restart it so it reads GITHUB_WEBHOOK_SECRET from .dev.vars.')
  if (!response.ok) fail(`The dev server answered ${response.status}: ${await response.text()}`)
}

// mentions: the keys its description only mentions, like "TCK-3, TCK-4", or null.
type Row = {
  number: number
  title: string
  state: string
  draft: number
  head_sha: string
  author: string
  author_id: number
  mentions: string | null
}
const one = (sql: string) => {
  const [result] = querySql(sql) as unknown as { columns: string[]; rows: unknown[][] }[]
  const row = result?.rows[0]
  return row && (Object.fromEntries(result.columns.map((column, index) => [column, row[index]])) as Record<string, unknown>)
}
const quote = (text: string) => `'${text.replaceAll("'", "''")}'`

const find = (number: number) =>
  one(
    `SELECT number, title, state, draft, head_sha, author, author_id,
       (SELECT group_concat((SELECT key FROM projects WHERE id = issues.project_id) || '-' || issues.key_number, ', ')
        FROM issue_pull_requests AS link JOIN issues ON issues.number = link.issue_number
        WHERE link.repo = pull_requests.repo AND link.pr_number = pull_requests.number AND link.moves = 0) AS mentions
     FROM pull_requests WHERE repo = ${quote(REPO)} AND number = ${number}`,
  ) as Row | undefined

function stored(numberText: string | undefined): Row {
  const number = Number(numberText)
  if (!Number.isInteger(number) || number < 1) fail('Name the pull request by its number, like: pnpm fake-github ready 3')
  const row = find(number)
  if (!row) fail(`No fake pull request #${number}. Open one with: pnpm fake-github open TCK-1`)
  return row
}

// The pull request as a delivery describes it, from what's stored plus the change.
const pullRequest = (row: Row, change: Partial<{ state: string; merged: boolean; draft: boolean }> = {}) => ({
  number: row.number,
  title: row.title,
  // Keys here only mention their issues: no closing word comes before them.
  body: row.mentions && `Follow-ups: ${row.mentions}`,
  html_url: `https://github.com/${REPO}/pull/${row.number}`,
  state: change.state ?? (row.state === 'open' ? 'open' : 'closed'),
  merged: change.merged ?? row.state === 'merged',
  draft: change.draft ?? row.draft === 1,
  user: { login: row.author, id: row.author_id },
  head: { ref: `fake-${row.number}`, sha: row.head_sha },
})

// The dev user's GitHub account, made up and linked once, so --mine pull requests are theirs.
function me() {
  const ada = one("SELECT github_id, github_login FROM users WHERE email = 'ada@tack.test'")
  if (!ada) fail('No ada@tack.test in the local database. Run pnpm db:seed first.')
  if (ada.github_login) return { login: String(ada.github_login), id: Number(ada.github_id) }
  runSql("UPDATE users SET github_id = 4242, github_login = 'ada-dev' WHERE email = 'ada@tack.test'", [])
  console.log('Linked Ada to the fake GitHub account ada-dev.')
  return { login: 'ada-dev', id: 4242 }
}

const sha = () => randomBytes(20).toString('hex')

switch (command) {
  case 'open': {
    if (!rest.length) fail('Name the issues it mentions, like: pnpm fake-github open TCK-1')
    const number = Number(one(`SELECT coalesce(max(number), 0) + 1 AS next FROM pull_requests WHERE repo = ${quote(REPO)}`)!.next)
    const author = flag('mine') ? me() : { login: 'octocat', id: 583231 }
    const title = `${option('title') ?? 'Fake change for'} ${rest.join(' ')}`
    const mentions =
      option('mention')
        ?.split(/[\s,]+/)
        .filter(Boolean)
        .join(', ') || null
    const row: Row = {
      number,
      title,
      state: 'open',
      draft: Number(flag('draft')),
      head_sha: sha(),
      author: author.login,
      author_id: author.id,
      mentions,
    }
    await deliver('pull_request', { action: 'opened', pull_request: pullRequest(row), repository })
    console.log(`Opened #${number} "${title}"${flag('draft') ? ' as a draft' : ''}${mentions ? `, mentioning ${mentions}` : ''}.`)
    break
  }
  case 'ready':
  case 'draft': {
    const row = stored(rest[0])
    const draft = command === 'draft'
    await deliver('pull_request', {
      action: draft ? 'converted_to_draft' : 'ready_for_review',
      pull_request: pullRequest(row, { draft }),
      repository,
    })
    console.log(`#${row.number} is ${draft ? 'a draft again' : 'ready for review'}.`)
    break
  }
  case 'review': {
    const row = stored(rest[0])
    const states: Record<string, string> = { approve: 'approved', changes: 'changes_requested', comment: 'commented', dismiss: 'approved' }
    const state = states[rest[1] ?? '']
    if (!state) fail('Say how: pnpm fake-github review <number> approve|changes|comment|dismiss')
    const action = rest[1] === 'dismiss' ? 'dismissed' : 'submitted'
    // --bot, or a login ending in [bot] as GitHub Apps' do, sends user type Bot; an unknown login gets a made-up id of its own.
    const login = option('as') ?? (flag('bot') ? 'claude[bot]' : 'grace-dev')
    const known: Record<string, number> = { 'grace-dev': 5001, 'claude[bot]': 5002 }
    const id = known[login] ?? 6000 + [...login].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 90000, 0)
    const user = flag('mine') ? { ...me(), type: 'User' } : { login, id, type: flag('bot') || login.endsWith('[bot]') ? 'Bot' : 'User' }
    await deliver('pull_request_review', {
      action,
      pull_request: { number: row.number },
      review: { state, user },
      repository,
    })
    console.log(`${user.login} ${action === 'dismissed' ? 'had their review dismissed' : `reviewed #${row.number}: ${state}`}.`)
    break
  }
  case 'checks': {
    const row = stored(rest[0])
    const outcome = rest[1]
    if (outcome !== 'pass' && outcome !== 'fail' && outcome !== 'running') fail('Say how: pnpm fake-github checks <number> pass|fail|running')
    const running = outcome === 'running'
    const name = option('name') ?? 'test'
    // A new run each time, as a rerun is: the newest run of a check is the one that counts. It ran 1 to 5 minutes.
    const id = Date.now()
    const now = id
    const time = (at: number) => `${new Date(at).toISOString().slice(0, 19)}Z`
    await deliver('check_run', {
      action: running ? 'created' : 'completed',
      check_run: {
        id,
        head_sha: row.head_sha,
        name,
        status: running ? 'in_progress' : 'completed',
        conclusion: running ? null : outcome === 'pass' ? 'success' : 'failure',
        html_url: `https://github.com/${REPO}/runs/${id}`,
        started_at: time(now - (60 + Math.floor(Math.random() * 240)) * 1000),
        completed_at: running ? null : time(now),
      },
      repository,
    })
    console.log(`${name} on #${row.number}: ${outcome === 'pass' ? 'passing' : outcome === 'fail' ? 'failing' : 'running'}.`)
    break
  }
  case 'merge':
  case 'close': {
    const row = stored(rest[0])
    const merged = command === 'merge'
    await deliver('pull_request', { action: 'closed', pull_request: pullRequest(row, { state: 'closed', merged }), repository })
    console.log(`#${row.number} ${merged ? 'merged' : 'closed without merging'}.`)
    break
  }
  case 'push': {
    const [key, title] = rest
    if (!key || !title) fail('Name the issue and the message, like: pnpm fake-github push TCK-1 "Fix the redirect"')
    const id = sha()
    // --branch: the key goes in the branch's name, as Copy git branch name gives it, instead of the message.
    const onBranch = flag('branch')
    const branch = onBranch ? [key, ...title.split(/[^A-Za-z0-9]+/)].filter(Boolean).join('-').toLowerCase() : 'main'
    const message = onBranch ? title : `${title} (${key})`
    await deliver('push', {
      ref: `refs/heads/${branch}`,
      deleted: false,
      repository,
      commits: [{ id, message, url: `https://github.com/${REPO}/commit/${id}`, distinct: true, author: { name: 'Ada', username: me().login } }],
    })
    console.log(`Pushed ${id.slice(0, 7)} "${message}" to ${branch}.`)
    break
  }
  case 'app': {
    const FAKE = 'tack-dev-fake'
    const existing = one('SELECT slug FROM github_app')
    if (existing && existing.slug !== FAKE) fail(`The local database holds a real app, ${String(existing.slug)}; Settings → GitHub disconnects it.`)
    runSql('DELETE FROM github_repos WHERE installation_id = 9000', [])
    runSql('DELETE FROM github_installations WHERE id = 9000', [])
    runSql('DELETE FROM github_app WHERE slug = ?', [FAKE])
    if (flag('remove')) {
      console.log('Removed the fake GitHub App and its repositories.')
      break
    }
    // A real key, so the Worker can sign the JWT `serve` takes for an installation token. In the SQL, since cf reads a
    // parameter starting with "-" as a flag.
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
    runSql(
      `INSERT INTO github_app (id, app_id, slug, html_url, owner, client_id, client_secret, webhook_secret, private_key)
       VALUES (1, 1, ?, 'https://github.com/apps/tack-dev-fake', 'tack-dev', 'fake', 'fake', 'fake', ${quote(key)})`,
      [FAKE],
    )
    runSql("INSERT INTO github_installations (id, account, account_type) VALUES (9000, 'tack-dev', 'Organization')", [])
    const names = [
      REPO,
      'tack-dev/a-much-longer-repository-name-for-testing',
      ...Array.from({ length: 15 }, (_, index) => `tack-dev/repo-${index + 1}`),
    ]
    names.forEach((name, index) =>
      runSql('INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (?, 9000, ?, ?)', [
        String(9000 + index),
        name,
        String(index % 2),
      ]),
    )
    console.log(`Made the fake GitHub App ${FAKE}, installed on ${names.length} repositories. Undo it with --remove.`)
    break
  }
  case 'serve': {
    const port = Number(option('port') ?? 5299)
    const api = `http://localhost:${port}`
    const vars = existsSync('.dev.vars') ? readFileSync('.dev.vars', 'utf8') : ''
    const set = vars.match(/^GITHUB_API_URL=(.*)$/m)?.[1]
    if (set && set !== api) fail(`.dev.vars sets GITHUB_API_URL to ${set}: make it ${api}, or pass --port.`)
    if (!set) {
      appendFileSync('.dev.vars', `${vars && !vars.endsWith('\n') ? '\n' : ''}GITHUB_API_URL=${api}\n`)
      console.log('Added GITHUB_API_URL to .dev.vars: restart the dev server so the Worker calls here.')
    }
    const answer = (response: ServerResponse, status: number, body: unknown) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    createServer(async (request, response) => {
      let text = ''
      for await (const chunk of request) text += chunk
      const path = request.url ?? ''
      console.log(request.method, path)
      if (request.method === 'POST' && /^\/app\/installations\/\d+\/access_tokens$/.test(path)) return answer(response, 201, { token: 'fake' })
      const merging = path.match(/^\/repos\/tack-dev\/fake\/pulls\/(\d+)\/merge$/)
      if (request.method !== 'PUT' || !merging) return answer(response, 404, { message: 'Not Found' })
      const row = find(Number(merging[1]))
      if (!row) return answer(response, 404, { message: 'Not Found' })
      if (row.state !== 'open' || row.draft) return answer(response, 405, { message: 'Pull Request is not mergeable' })
      if ((JSON.parse(text || '{}') as { sha?: string }).sha !== row.head_sha) {
        return answer(response, 409, { message: 'Head branch was modified. Review and try the merge again.' })
      }
      const failing = one(
        `SELECT name FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${quote(REPO)} AND head_sha = ${quote(row.head_sha)} GROUP BY name)
         AND conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure')`,
      )
      if (failing) return answer(response, 405, { message: `Required status check "${String(failing.name)}" is failing.` })
      await deliver('pull_request', { action: 'closed', pull_request: pullRequest(row, { state: 'closed', merged: true }), repository })
      console.log(`#${row.number} squash-merged.`)
      answer(response, 200, { sha: sha(), merged: true, message: 'Pull Request successfully merged' })
    }).listen(port, () => console.log(`Fake GitHub API at ${api}. Stop it with Ctrl+C.`))
    break
  }
  default:
    fail(
      readFileSync(new URL(import.meta.url), 'utf8')
        .match(/^\/\/ {3}pnpm.*$/gm)!
        .map((line) => line.slice(3))
        .join('\n'),
    )
}
