// pnpm run deploy: the steps under Deploying in docs/tooling.md. Its last line, `deploy: live <sha>`, is what an agent
// waiting on it reads.
import { execFileSync, spawnSync } from 'node:child_process'
import { prepareMachine } from './machine.ts'

prepareMachine()

const passes = (command: string, args: string[]) => {
  const { status, error } = spawnSync(command, args, { stdio: 'inherit' })
  if (error) console.error(`${command} didn't start: ${error.message}`)
  return status === 0
}
const step = (command: string, args: string[]) => {
  if (!passes(command, args)) process.exit(1)
}

// It builds and ships the files on disk, not the commit: another session's edits in this checkout never go live, and
// the `deployed` tag names exactly what was shipped.
const uncommitted = execFileSync('git', ['status', '--short'], { encoding: 'utf8' })
if (uncommitted) {
  console.log(`${uncommitted}Deploy refused: commit or stash these first (they would ship as they are on disk).`)
  process.exit(1)
}
if (!passes(process.execPath, ['scripts/gate-stamp.ts', 'check'])) step('sh', ['-c', 'pnpm check'])
step('sh', ['.githooks/oracles-since', 'deployed'])
step(process.execPath, ['scripts/cloudflare.ts', 'deploy'])
console.log(`\ndeploy: live ${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()}`)
