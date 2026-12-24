// pnpm merge <pr>… [--dry-run]: squash-merges pull requests only if the tree main would get passes the commit gate.
// CI (.github/workflows/ci.yml) checks each PR against the main it last ran on, not the batch squashed onto today's
// main, and a branch's own hook judged it on the main it started from. This squashes the PRs, in the order given, onto
// the latest origin/main in a temporary worktree, runs .githooks/pre-commit once on the result (migrations, pnpm check,
// the gap check sized as the hook sizes it, .githooks/oracles-since) and pnpm smoke, the app in a browser, then merges
// each on GitHub in order. When the stack fails, it checks them one at a
// time, each on main plus the ones that passed before it, merges those that pass and names the rest.
// Each merge needs the PR's head unchanged (--match-head-commit) and main where this run left it: at the start, main
// as checked; after each merge, exactly the commit that merge made. GitHub squashes each PR onto the main of the moment,
// which is the stack built here, so main's tree after each merge must equal the tree checked here; it stops at the
// first that doesn't. --dry-run stops before merging. A passing check stamps the squashed tree
// (scripts/gate-stamp.ts), so `pnpm run deploy` on the main that gets it skips pnpm check.
// Before any of that, a PR whose issue has an open blocking question in Tack is left out, with the question named, and
// the rest go on; when Tack can't be asked, nothing merges. Then it waits for the checks main requires on GitHub, which
// would refuse the merge while one runs, and leaves out a PR whose check failed or is still running after CI_WAIT.
// Its last line is the verdict, also when it crashes: `merge: done <main's new commit>` once every PR given is merged,
// `merge: dry run passed, nothing merged`, or `merge: FAILED: <why>`. No verdict means it was killed: a failure too.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepareMachine } from './machine.ts'

export type Pr = { number: string; headRefOid: string; title: string; url: string }
// trees: the tree after each PR of the stack is squashed on, the last one the tree the gate passed.
type Check = { ok: true; trees: string[] } | { ok: false; problem: string }
export type Landed = { sha: string; parent: string; tree: string }

// What Tack says: each pull request's issues (GET /api/pull-requests) and the open questions (GET /api/questions).
export type Pull = { url: string; issues: number[] }
export type Question = { issueNumber: number; key: string; body: string; blocking: boolean }

// The PRs an open blocking question holds back, each with its questions named. A PR Tack doesn't list has no issues.
export const held = (prs: Pr[], pulls: Pull[], questions: Question[]) =>
  prs.flatMap((pr) => {
    const issues = pulls.find((pull) => pull.url === pr.url)?.issues ?? []
    const open = questions.filter((question) => question.blocking && issues.includes(question.issueNumber))
    const named = open.map(({ key, body }) => `${key} "${body.split('\n')[0]!.slice(0, 100)}"`)
    return open.length ? [{ pr, problem: `#${pr.number} waits on an answer in Tack: ${named.join(', ')}` }] : []
  })

// One required check on GitHub, as `gh pr checks --json name,bucket` gives it.
export type Required = { name: string; bucket: string }

// Where a PR's required checks stand: null when they passed, what still runs, or what failed. GitHub lists no checks for
// the first seconds after a push, when only `blocked` (it won't merge the PR) tells that from a repository requiring none.
export const ciState = (checks: Required[], blocked: boolean): { running?: string; failed?: string } | null => {
  const named = (...buckets: string[]) =>
    checks
      .filter((check) => buckets.includes(check.bucket))
      .map((check) => check.name)
      .join(', ')
  const failed = named('fail', 'cancel')
  if (failed) return { failed }
  const running = named('pending') || (checks.length === 0 && blocked ? 'not started' : '')
  return running ? { running } : null
}

// Asks for each PR's checks until none still runs or `tries` are used up; returns the PRs that can't merge, with why.
export const awaitCi = async (
  prs: Pr[],
  tries: number,
  ops: { state: (pr: Pr) => ReturnType<typeof ciState>; sleep: () => Promise<unknown>; log: (line: string) => void },
) => {
  const out: { pr: Pr; problem: string }[] = []
  let running = prs.map((pr) => ({ pr, name: '' }))
  for (let attempt = 1; running.length; attempt++) {
    running = running.flatMap(({ pr }) => {
      const state = ops.state(pr)
      if (state?.failed) out.push({ pr, problem: `#${pr.number} fails on GitHub: ${state.failed}` })
      return state?.running ? [{ pr, name: state.running }] : []
    })
    if (!running.length) break
    if (attempt === tries) {
      out.push(...running.map(({ pr, name }) => ({ pr, problem: `#${pr.number} still waits for GitHub: ${name}. Run this again once it passes` })))
      break
    }
    if (attempt === 1) ops.log(`waiting for GitHub: ${running.map(({ pr, name }) => `#${pr.number} (${name})`).join(', ')}`)
    await ops.sleep()
  }
  return out
}

// The PRs to merge, in order, and those left out with why. The whole stack is checked first; one at a time only when
// it fails, so one bad PR doesn't hold back the rest.
export const pick = (prs: Pr[], check: (stack: Pr[]) => Check, log: (line: string) => void) => {
  const whole = check(prs)
  if (whole.ok) return { passed: prs, trees: whole.trees, failed: [] }
  if (prs.length === 1) return { passed: [], trees: [], failed: prs.map((pr) => ({ pr, problem: whole.problem })) }
  log(`the stack fails: ${whole.problem}\nchecking one at a time`)
  const passed: Pr[] = []
  const failed: { pr: Pr; problem: string }[] = []
  let trees: string[] = []
  for (const pr of prs) {
    const result = check([...passed, pr])
    if (result.ok) {
      passed.push(pr)
      trees = result.trees
    } else failed.push({ pr, problem: result.problem })
  }
  return { passed, trees, failed }
}

// Merges each PR on GitHub in order; returns why it stopped, or null once all are merged.
export const land = (
  prs: Pr[],
  trees: string[],
  main: string,
  ops: { mainSha: () => string; merge: (pr: Pr) => Landed; log: (line: string) => void },
): string | null => {
  let expected = main
  for (const [i, pr] of prs.entries()) {
    const rest = prs
      .slice(i)
      .map((p) => `#${p.number}`)
      .join(' ')
    // A crash here can come after GitHub merged the PR, so what's known is said instead.
    const broke = (doing: string, error: unknown) => {
      const done = prs.slice(0, i).map((p) => `#${p.number}`)
      return `${doing}: ${(error as Error).message.trim()}\nmerged before that: ${done.join(' ') || 'none'}; look on GitHub which of ${rest} landed`
    }
    let now: string
    try {
      now = ops.mainSha()
    } catch (error) {
      return broke("couldn't read main", error)
    }
    if (now !== expected) return `main moved to ${now.slice(0, 7)}, a commit this run didn't make: ${rest} not merged, run this again`
    let landed: Landed
    try {
      landed = ops.merge(pr)
    } catch (error) {
      return broke(`merging #${pr.number} broke off`, error)
    }
    ops.log(`merged #${pr.number}`)
    const after = prs.slice(i + 1).map((p) => `#${p.number}`)
    const unmerged = after.length ? `; ${after.join(' ')} not merged` : ''
    if (landed.parent !== expected) {
      return `#${pr.number} landed on ${landed.parent.slice(0, 7)}, not the main it was checked on: check main${unmerged}`
    }
    if (landed.tree !== trees[i]) {
      return `main's tree after #${pr.number} isn't the one checked here, so deploy won't skip pnpm check: check main${unmerged}`
    }
    expected = landed.sha
  }
  return null
}

// Ten minutes: the full gap check, the longest job, takes about nine on GitHub.
const CI_WAIT = { tries: 41, seconds: 15 }

// A reason not to merge, as opposed to a crash, whose stack is worth printing.
export class Refused extends Error {}

// Runs the merge and answers its last line and exit code, whatever happens in it.
export const verdict = async (merge: () => Promise<string>, print: (error: unknown) => void) => {
  try {
    return { line: `merge: ${await merge()}`, code: 0 }
  } catch (error) {
    if (!(error instanceof Refused)) print(error)
    // One line, so the last one always says FAILED.
    const why = (error instanceof Error ? error.message : String(error)).trim().replace(/\s*\n\s*/g, '; ')
    return { line: `merge: FAILED: ${why}`, code: 1 }
  }
}

// Merges, or only checks with --dry-run, and answers how it ended; throws when any PR given isn't merged.
async function merge(args: string[]) {
  const dryRun = args.includes('--dry-run')
  const numbers = [...new Set(args.filter((arg) => /^\d+$/.test(arg)))]
  const refuse = (why: string): never => {
    throw new Refused(why)
  }
  if (numbers.length === 0) refuse('usage: pnpm merge <pull request number>… [--dry-run]')

  const run = (command: string, commandArgs: string[], cwd?: string) =>
    execFileSync(command, commandArgs, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const mainSha = () => run('git', ['ls-remote', 'origin', 'refs/heads/main']).split(/\s/)[0] ?? ''
  const list = (prs: Pr[]) => prs.map((pr) => `#${pr.number}`).join(' ')

  // An old checkout would merge by old rules (TCK-320): one from before pnpm smoke skipped it.
  run('git', ['fetch', '--quiet', 'origin', 'main'])
  if (run('git', ['log', '--oneline', 'HEAD..origin/main', '--', 'scripts/merge.ts']))
    refuse('main has a newer scripts/merge.ts than this checkout: git merge --ff-only origin/main, then run this again')

  const prs = numbers.map((number): Pr => {
    type View = { state: string; isDraft: boolean; baseRefName: string; headRefOid: string; title: string; url: string }
    const view = JSON.parse(run('gh', ['pr', 'view', number, '--json', 'state,isDraft,baseRefName,headRefOid,title,url'])) as View
    if (view.state !== 'OPEN') refuse(`#${number} is ${view.state.toLowerCase()}`)
    if (view.isDraft) refuse(`#${number} is a draft`)
    if (view.baseRefName !== 'main') refuse(`#${number} merges into ${view.baseRefName}, not main`)
    return { number, headRefOid: view.headRefOid, title: view.title, url: view.url }
  })

  let waiting: ReturnType<typeof held> = []
  try {
    const tack = (route: string) => JSON.parse(run(process.execPath, ['scripts/tack.ts', 'api', 'GET', route])) as unknown
    waiting = held(prs, tack('api/pull-requests') as Pull[], tack('api/questions') as Question[])
  } catch (error) {
    refuse(`Tack didn't say which questions are open: ${(error as Error).message}`)
  }
  const answered = prs.filter((pr) => !waiting.some((one) => one.pr === pr))
  const unready = await awaitCi(answered, CI_WAIT.tries, {
    log: console.log,
    sleep: () => new Promise((done) => setTimeout(done, CI_WAIT.seconds * 1000)),
    state: (pr) => {
      // Exits non-zero while a check runs, after one failed and when there are none, so what it printed is read instead.
      const { stdout, error } = spawnSync('gh', ['pr', 'checks', pr.number, '--required', '--json', 'name,bucket'], { encoding: 'utf8' })
      if (error) throw error
      const checks = JSON.parse(stdout.trim() || '[]') as Required[]
      const blocked = checks.length === 0 && run('gh', ['pr', 'view', pr.number, '--json', 'mergeStateStatus']).includes('BLOCKED')
      return ciState(checks, blocked)
    },
  })
  const free = answered.filter((pr) => !unready.some((one) => one.pr === pr))

  run('git', ['fetch', '--quiet', 'origin', 'main', ...numbers.map((n) => `pull/${n}/head`)])
  const main = run('git', ['rev-parse', 'origin/main'])
  for (const pr of prs) console.log(`#${pr.number} ${pr.title}`)

  const dir = mkdtempSync(join(tmpdir(), `tack-merge-${numbers.join('-')}-`))
  const check = (stack: Pr[]): Check => {
    console.log(`checking ${stack.map((pr) => pr.headRefOid.slice(0, 7)).join(' + ')} squashed onto main ${main.slice(0, 7)}`)
    run('git', ['reset', '--quiet', '--hard', main], dir)
    run('git', ['clean', '--quiet', '-fd'], dir)
    const trees: string[] = []
    for (const [i, pr] of stack.entries()) {
      // Without rerere, which every worktree shares: a trial merge's conflict isn't one to learn from (TCK-310).
      if (
        spawnSync('git', ['-c', 'rerere.enabled=false', 'merge', '--squash', '--quiet', pr.headRefOid], { cwd: dir, stdio: 'inherit' }).status !== 0
      ) {
        const onto = i === 0 ? 'main' : `main plus ${list(stack.slice(0, i))}`
        return { ok: false, problem: `#${pr.number} conflicts with ${onto}: merge main into the branch, then run this again` }
      }
      // A scratch commit, so the next PR squashes onto this one; the gate runs below on the whole stack.
      run('git', ['commit', '--quiet', '--no-verify', '--allow-empty', '-m', `#${pr.number}`], dir)
      trees.push(run('git', ['rev-parse', 'HEAD^{tree}'], dir))
    }
    // The gate sees the stack staged on main, as one commit, like the hook on a branch's own commit.
    run('git', ['reset', '--quiet', '--soft', main], dir)
    // A command that never started prints nothing above, so its start error is named instead.
    // Through a shell: on Windows pnpm can be only a pnpm.cmd, which spawn doesn't find.
    const install = spawnSync('pnpm install --frozen-lockfile --prefer-offline --silent', { cwd: dir, stdio: 'inherit', shell: true })
    if (install.status !== 0) {
      return { ok: false, problem: `pnpm install fails on ${list(stack)} squashed onto main (${install.error?.message ?? 'above'})` }
    }
    const gate = spawnSync('sh', ['.githooks/pre-commit'], { cwd: dir, stdio: 'inherit' })
    if (gate.status !== 0) {
      return { ok: false, problem: `the commit gate fails on ${list(stack)} squashed onto main (${gate.error?.message ?? 'above'})` }
    }
    const smoke = spawnSync('sh', ['-c', 'node scripts/gate-stamp.ts smoke || pnpm --silent smoke'], { cwd: dir, stdio: 'inherit' })
    if (smoke.status !== 0) {
      return { ok: false, problem: `pnpm smoke fails on ${list(stack)} squashed onto main (${smoke.error?.message ?? 'above'})` }
    }
    return { ok: true, trees }
  }

  let picked: ReturnType<typeof pick> = { passed: [], trees: [], failed: [] }
  try {
    if (free.length) {
      run('git', ['worktree', 'add', '--quiet', '--detach', dir, main])
      picked = pick(free, check, console.log)
    }
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', dir])
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch (error) {
      console.warn(`Could not remove ${dir}: ${(error as Error).message}`)
    }
  }
  const { passed, trees } = picked
  const failed = [...waiting, ...unready, ...picked.failed]
  const problems = failed.map(({ problem }) => problem).join('\n')
  if (passed.length === 0 && failed.length === 1) refuse(problems)
  if (problems) console.error(problems)
  const rejected = list(failed.map(({ pr }) => pr))
  if (passed.length === 0) refuse(`${rejected} fail (above)`)
  const left = failed.length ? `; not ${rejected} (above)` : ''

  if (dryRun) {
    if (mainSha() !== main) refuse('main moved during the check: run this again')
    const passes = `${list(passed)} ${passed.length === 1 ? 'passes' : 'pass'} the commit gate and pnpm smoke on main ${main.slice(0, 7)}`
    if (failed.length) refuse(`dry run: ${passes}${left}`)
    console.log(`would merge: ${passes}`)
    return 'dry run passed, nothing merged'
  }
  let landedSha = main
  const stopped = land(passed, trees, main, {
    mainSha,
    log: console.log,
    merge: (pr) => {
      // The PR's title, not GitHub's default, which takes a lone commit's title (a WIP one, TCK-163).
      run('gh', ['pr', 'merge', pr.number, '--squash', '--subject', `${pr.title} (#${pr.number})`, '--match-head-commit', pr.headRefOid])
      const { mergeCommit } = JSON.parse(run('gh', ['pr', 'view', pr.number, '--json', 'mergeCommit'])) as { mergeCommit: { oid: string } }
      run('git', ['fetch', '--quiet', 'origin', 'main'])
      const sha = mergeCommit.oid
      landedSha = sha
      return { sha, parent: run('git', ['rev-parse', `${sha}^`]), tree: run('git', ['rev-parse', `${sha}^{tree}`]) }
    },
  })
  if (stopped) refuse(stopped)
  if (failed.length) refuse(`merged only ${list(passed)}${left}`)
  return `done ${landedSha.slice(0, 7)}`
}

if (import.meta.main) {
  prepareMachine()
  const { line, code } = await verdict(() => merge(process.argv.slice(2)), console.error)
  console.log(line)
  process.exitCode = code
}
