// node scripts/push-statuses.ts, from the pre-push hook with git's ref lines on stdin: posts each pushed branch head's
// result to GitHub as commit statuses, one per pnpm check step and `oracles` when a full gap check passed, so its pull
// request shows checks on GitHub and on the Tack issue page. It runs no check: the result is the gate stamp
// (scripts/gate-stamp.ts) the pre-commit hook, `pnpm oracles` or `pnpm merge` left on the commit's tree, so a commit
// whose tree never passed here (committed with --no-verify, or on another machine) posts nothing. The statuses are
// informational: a dev machine posts them, so the gate stays `pnpm merge`. It never fails or holds up a push: gh
// missing, signed out or offline only prints a warning.
import { execFileSync, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
    const child = spawn('gh', [...args, '-f', `description=${description}`], { timeout: 15_000, stdio: ['ignore', 'ignore', 'pipe'] })
    let error = ''
    child.stderr.on('data', (chunk) => (error += chunk))
    child.on('error', (e) => done(e.message))
    child.on('close', (code) => done(code === 0 ? null : error.trim().split('\n')[0] || `gh exited with ${code}`))
  })

if (import.meta.main) {
  try {
    const cwd = process.cwd()
    for (const sha of pushedHeads(readFileSync(0, 'utf8'))) {
      const tree = execFileSync('git', ['rev-parse', `${sha}^{tree}`], { encoding: 'utf8' }).trim()
      const names = contexts((gate) => isStamped(cwd, gate, tree))
      if (names.length === 0) {
        console.log(`statuses: none for ${sha.slice(0, 7)}, its tree never passed pnpm check here`)
        continue
      }
      const errors = (await Promise.all(names.map((name) => post(sha, name)))).filter(Boolean)
      if (errors.length) console.log(`statuses: not posted for ${sha.slice(0, 7)} (${errors[0]}); the push goes on`)
      else console.log(`statuses: ${names.join(', ')} posted for ${sha.slice(0, 7)}`)
    }
  } catch (e) {
    console.log(`statuses: skipped (${e instanceof Error ? e.message : e}); the push goes on`)
  }
}
