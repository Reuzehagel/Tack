// pnpm check: typecheck, lint, format, the tests, and the API tests again on Miniflare (workerd), all at the same time,
// so the check takes as long as its slowest step instead of their sum. Each step prints one line; a failing step also
// prints its whole output, and fails the check. A pass stamps the tree on disk (scripts/gate-stamp.ts), so the
// pre-commit hook after it skips the check.
import { execFileSync, spawn } from 'node:child_process'
import { diskTree, stamp } from './gate-stamp.ts'

// The tracked files whose copy on disk has CRLF line endings, from `git ls-files --eol`. .gitattributes asks for LF,
// but a checkout made before it keeps CRLF in files nobody has touched since, and then format and snapshot tests fail
// with diffs that look identical.
export const crlfFiles = (eol: string) =>
  eol
    .split('\n')
    .filter((line) => line.split(/\s+/)[1] === 'w/crlf')
    .map((line) => line.slice(line.indexOf('\t') + 1))

export const steps = [
  ['typecheck', 'pnpm --silent typecheck'],
  ['lint', 'oxlint --deny-warnings'],
  ['format', 'oxfmt --check'],
  ['tests', 'vitest run'],
  ['workerd', 'pnpm --silent test:workerd'],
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
  const crlf = crlfFiles(execFileSync('git', ['ls-files', '--eol'], { cwd, encoding: 'utf8' }))
  if (crlf.length) {
    console.log(
      `FAILED line endings: ${crlf.length} tracked file(s) have CRLF on disk, from a checkout older than .gitattributes:\n${crlf.slice(0, 10).join('\n')}${crlf.length > 10 ? '\n…' : ''}\nFor each one you haven't changed, delete it and run \`git checkout -- <file>\`, which writes it back with LF.`,
    )
    process.exit(1)
  }
  const tree = diskTree(cwd)
  const passed = (await Promise.all(steps.map(run))).every(Boolean)
  // A file edited while the steps ran means they may not have checked the tree read before them.
  if (passed && diskTree(cwd) === tree) stamp(cwd, 'check', tree)
  process.exit(passed ? 0 : 1)
}
