// pnpm merge <pr> [--dry-run]: squash-merges a pull request only if the tree main would get passes the commit gate.
// Nothing on GitHub checks a merge here (no Actions, and the Free plan can't require checks on a private repository),
// and a branch's own hook judged it on the main it started from. This squashes the PR onto the latest origin/main in a
// temporary worktree, runs .githooks/pre-commit there (migrations, pnpm check, the oracle gaps of the changed lines),
// and merges on GitHub only if neither the PR's head nor main moved since. --dry-run stops before the merge. A passing
// check stamps the squashed tree (scripts/gate-stamp.ts), so `pnpm run deploy` on the main that gets it skips pnpm check.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const pr = args.find((arg) => /^\d+$/.test(arg))
if (!pr) {
  console.error('usage: pnpm merge <pull request number> [--dry-run]')
  process.exit(2)
}

const run = (command: string, commandArgs: string[], cwd?: string) =>
  execFileSync(command, commandArgs, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const refuse = (why: string): never => {
  console.error(`merge refused: ${why}`)
  process.exit(1)
}
const mainSha = () => run('git', ['ls-remote', 'origin', 'refs/heads/main']).split(/\s/)[0]

type Pr = { state: string; isDraft: boolean; baseRefName: string; headRefOid: string; title: string }
const { state, isDraft, baseRefName, headRefOid, title } = JSON.parse(
  run('gh', ['pr', 'view', pr, '--json', 'state,isDraft,baseRefName,headRefOid,title']),
) as Pr
if (state !== 'OPEN') refuse(`#${pr} is ${state.toLowerCase()}`)
if (isDraft) refuse(`#${pr} is a draft`)
if (baseRefName !== 'main') refuse(`#${pr} merges into ${baseRefName}, not main`)

run('git', ['fetch', '--quiet', 'origin', 'main', `pull/${pr}/head`])
const main = run('git', ['rev-parse', 'origin/main'])
console.log(`#${pr} ${title}\nchecking ${headRefOid.slice(0, 7)} squashed onto main ${main.slice(0, 7)}`)

const dir = mkdtempSync(join(tmpdir(), `tack-merge-${pr}-`))
let problem: string | null = null
try {
  run('git', ['worktree', 'add', '--quiet', '--detach', dir, main])
  if (spawnSync('git', ['merge', '--squash', '--quiet', headRefOid], { cwd: dir, stdio: 'inherit' }).status !== 0) {
    problem = `#${pr} conflicts with main: merge main into the branch, then run this again`
  } else if (spawnSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--silent'], { cwd: dir, stdio: 'inherit' }).status !== 0) {
    problem = `pnpm install fails on #${pr} squashed onto main (above)`
  } else if (spawnSync('sh', ['.githooks/pre-commit'], { cwd: dir, stdio: 'inherit' }).status !== 0) {
    problem = `the commit gate fails on #${pr} squashed onto main (above)`
  }
} finally {
  spawnSync('git', ['worktree', 'remove', '--force', dir])
  rmSync(dir, { recursive: true, force: true })
}
if (problem) refuse(problem)
if (mainSha() !== main) refuse('main moved during the check: run this again')
if (dryRun) {
  console.log(`would merge: #${pr} passes the commit gate on main ${main.slice(0, 7)}`)
  process.exit(0)
}
run('gh', ['pr', 'merge', pr, '--squash', '--match-head-commit', headRefOid])
console.log(`merged #${pr}`)
