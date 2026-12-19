// node scripts/push-statuses.ts, from the pre-push hook with git's ref lines on stdin: posts each pushed branch head's
// result to GitHub as commit statuses, one per pnpm check step and `oracles` when a full gap check passed, so its pull
// request shows checks on GitHub and on the Tack issue page. It runs no check: the result is the gate stamp
// (scripts/gate-stamp.ts) the pre-commit hook, `pnpm oracles` or `pnpm merge` left on the commit's tree, so a commit
// whose tree never passed here (committed with --no-verify, or on another machine) posts nothing. The statuses are
// informational: a dev machine posts them, so the gate stays `pnpm merge`. It never fails or holds up a push: pre-push
// runs before GitHub has the commit, so a detached copy (`--post <sha> <contexts…>`) posts them once the push is done,
// retrying while GitHub answers "No commit found", and logs to tack-push-statuses.log in the git dir; gh missing,
// signed out or offline only ends up there.
import { execFileSync, spawn } from 'node:child_process'
import { openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { steps } from './check.ts'
import { isStamped } from './gate-stamp.ts'

// The branch heads a push sends, from git's pre-push lines `<local ref> <local sha> <remote ref> <remote sha>`; tags
// and deleted branches post nothing.
export const pushedHeads = (input: string) => {
  const heads = input.split('\n').flatMap((line) => {
    const [, sha, remoteRef] = line.trim().split(/\s+/)
    return sha && remoteRef?.startsWith('refs/heads/') && !/^0+$/.test(sha) ? [sha] : []
  })
  return [...new Set(heads)]
}

// The statuses a tree has earned: every pnpm check step when it passed the check, `oracles` when it passed a full run.
export const contexts = (passed: (gate: 'check' | 'oracles') => boolean) => [
  ...(passed('check') ? steps.map(([name]) => name) : []),
  ...(passed('oracles') ? ['oracles'] : []),
]

// Resolves to gh's error, or null once the status is posted.
const post = (sha: string, context: string) =>
  new Promise<string | null>((done) => {
    const args = ['api', '--silent', '-X', 'POST', `repos/{owner}/{repo}/statuses/${sha}`, '-f', 'state=success', '-f', `context=${context}`]
    const description = context === 'oracles' ? 'pnpm oracles passed on a dev machine' : 'pnpm check passed on a dev machine'
    // This runs in the detached copy, which has no console: without windowsHide, Windows opens a window per gh call.
    const child = spawn('gh', [...args, '-f', `description=${description}`], {
      timeout: 15_000,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    })
    let error = ''
    child.stderr.on('data', (chunk) => (error += chunk))
    child.on('error', (e) => done(e.message))
    child.on('close', (code) => done(code === 0 ? null : error.trim().split('\n')[0] || `gh exited with ${code}`))
  })

// Only a commit GitHub hasn't received yet is worth another try; gh missing, signed out or offline isn't.
export const retryable = (error: string) => error.includes('No commit found')

const tries = 7
const pause = 10_000

// The detached poster: every status, then again for those GitHub couldn't place yet, for about a minute.
const postAll = async (sha: string, names: string[]) => {
  let left = names
  for (let attempt = 1; ; attempt++) {
    const results = await Promise.all(left.map(async (name) => ({ name, error: await post(sha, name) })))
    const failed = results.filter((r) => r.error !== null)
    left = failed.map((r) => r.name)
    if (left.length === 0) return console.log(`${new Date().toISOString()} ${sha.slice(0, 7)}: ${names.join(', ')} posted`)
    const error = failed[0]?.error ?? ''
    if (!retryable(error) || attempt === tries)
      return console.log(`${new Date().toISOString()} ${sha.slice(0, 7)}: ${left.join(', ')} not posted (${error})`)
    await sleep(pause)
  }
}

if (import.meta.main) {
  const [flag, sha = '', ...names] = process.argv.slice(2)
  if (flag === '--post') await postAll(sha, names)
  else {
    try {
      const cwd = process.cwd()
      const log = join(
        execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', windowsHide: true }).trim(),
        'tack-push-statuses.log',
      )
      for (const head of pushedHeads(readFileSync(0, 'utf8'))) {
        const tree = execFileSync('git', ['rev-parse', `${head}^{tree}`], { encoding: 'utf8', windowsHide: true }).trim()
        const earned = contexts((gate) => isStamped(cwd, gate, tree))
        if (earned.length === 0) {
          console.log(`statuses: none for ${head.slice(0, 7)}, its tree never passed pnpm check here`)
          continue
        }
        const out = openSync(log, 'a')
        spawn(process.execPath, [import.meta.filename, '--post', head, ...earned], {
          detached: true,
          stdio: ['ignore', out, out],
          windowsHide: true,
        }).unref()
        console.log(`statuses: posting ${earned.join(', ')} for ${head.slice(0, 7)} once GitHub has it (${log})`)
      }
    } catch (e) {
      console.log(`statuses: skipped (${e instanceof Error ? e.message : e}); the push goes on`)
    }
  }
}
