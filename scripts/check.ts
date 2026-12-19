// pnpm check: typecheck, lint, format, the tests, and the API tests again on Miniflare (workerd), all at the same time,
// so the check takes as long as its slowest step instead of their sum. Each step prints one line; a failing step also
// prints its whole output, and fails the check.
import { spawn } from 'node:child_process'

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
  const passed = await Promise.all(steps.map(run))
  process.exit(passed.every(Boolean) ? 0 : 1)
}
