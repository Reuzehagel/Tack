// pnpm check: typecheck, lint, format, the tests, and the API tests again on Miniflare (workerd), all at the same time,
// so the check takes as long as its slowest step instead of their sum. Each step prints one line; a failing step also
// prints its whole output, and fails the check. A pass stamps the tree on disk (scripts/gate-stamp.ts), so the
// pre-commit hook after it skips the check. One check runs at a time in this repository's worktrees (takeTurn).
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { diskTree, stamp } from './gate-stamp.ts'

// The tracked files whose copy on disk has CRLF line endings, from `git ls-files --eol`. .gitattributes asks for LF,
// but a checkout made before it keeps CRLF in files nobody has touched since, and then format and snapshot tests fail
// with diffs that look identical.
export const crlfFiles = (eol: string) =>
  eol
    .split('\n')
    .filter((line) => line.split(/\s+/)[1] === 'w/crlf')
    .map((line) => line.slice(line.indexOf('\t') + 1))

const listCrlf = (cwd: string) => crlfFiles(execFileSync('git', ['-c', 'core.quotePath=false', 'ls-files', '--eol'], { cwd, encoding: 'utf8' }))

// Rewrites the tracked CRLF files in the checkout at `cwd` with LF, except those with uncommitted changes, staged or
// not, which it leaves as they are. It converts the file on disk instead of checking it out again, so an edit saved
// meanwhile isn't undone.
export function fixCrlf(cwd: string) {
  const changed = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', 'HEAD'], { cwd, encoding: 'utf8' }).split('\0')
  const files = listCrlf(cwd)
  const fixed = files.filter((file) => !changed.includes(file))
  for (const file of fixed) {
    const path = resolve(cwd, file)
    // latin1 keeps every byte as it is, whatever the file's encoding.
    writeFileSync(path, readFileSync(path, 'latin1').replaceAll('\r\n', '\n'), 'latin1')
  }
  return { fixed, skipped: files.filter((file) => changed.includes(file)) }
}

// Waits until no other check holds `file`, then holds it until the returned function runs. One check already fills every
// core, so four at once end no sooner than four in turn, and each failed on test timeouts. The
// hold is SQLite's lock on the file, which the system drops when the process ends, however it ends. After `cap` it goes
// ahead anyway, so a check that hangs can't stop the others.
export async function takeTurn(file: string, { cap = 10 * 60_000, poll = 500, log = console.log } = {}) {
  mkdirSync(dirname(file), { recursive: true })
  const lock = new DatabaseSync(file, { timeout: 0 })
  const started = Date.now()
  const waited = () => `${Math.round((Date.now() - started) / 1000)}s`
  for (let tries = 0; ; tries++) {
    try {
      lock.exec('BEGIN EXCLUSIVE')
      if (tries) log(`my turn, after ${waited()}`)
      break
    } catch (error) {
      const SQLITE_BUSY = 5
      if ((error as { errcode?: number }).errcode !== SQLITE_BUSY) throw error
    }
    if (Date.now() - started >= cap) {
      log(`another check still runs after ${waited()}; starting beside it`)
      break
    }
    if (!tries) log('waiting for the check in another worktree to finish, since several at once time out')
    await sleep(poll)
  }
  return () => lock.close()
}

// Each test step gets two fifths of the cores. Vitest's own default, nearly all of them for each, finishes no sooner, and
// a git process in a test then takes ten times as long.
const workers = Math.ceil(availableParallelism() * 0.4)

const steps = [
  ['typecheck', 'pnpm --silent typecheck'],
  ['lint', 'pnpm --silent lint'],
  ['format', 'oxfmt --check'],
  ['tests', `pnpm --silent test --maxWorkers=${workers}`],
  ['workerd', `pnpm --silent test:workerd --maxWorkers=${workers}`],
] as const

const run = ([name, command]: (typeof steps)[number]) =>
  new Promise<boolean>((done) => {
    const started = Date.now()
    let output = ''
    const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: '0' } })
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1)
      console.log(`${code === 0 ? 'ok    ' : 'FAILED'} ${name} (${seconds}s)`)
      if (code !== 0) console.log(output.trimEnd(), '\n')
      done(code === 0)
    })
  })

if (import.meta.main) {
  const cwd = process.cwd()
  const crlf = listCrlf(cwd)
  if (crlf.length) {
    console.log(
      `FAILED line endings: ${crlf.length} tracked file(s) have CRLF on disk, from a checkout older than .gitattributes:\n${crlf.slice(0, 10).join('\n')}${crlf.length > 10 ? '\n…' : ''}\nFor each one you haven't changed, delete it and run \`git checkout -- <file>\`, which writes it back with LF.`,
    )
    process.exit(1)
  }
  // The git dir every worktree shares, beside the gate stamps.
  const shared = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim()
  const endTurn = await takeTurn(resolve(shared, 'tack-gate', 'check.lock'))
  const tree = diskTree(cwd)
  const passed = (await Promise.all(steps.map(run))).every(Boolean)
  endTurn()
  // A file edited while the steps ran means they may not have checked the tree read before them.
  if (passed && diskTree(cwd) === tree) stamp(cwd, 'check', tree)
  process.exit(passed ? 0 : 1)
}
