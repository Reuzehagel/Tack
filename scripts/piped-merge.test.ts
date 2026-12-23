// .claude/hooks/piped-merge.mjs: what it refuses, and the commands that only mention the words, which it must not.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const file = new URL('../.claude/hooks/piped-merge.mjs', import.meta.url)
const { hidesExit } = (await import(/* @vite-ignore */ file.href)) as { hidesExit: (command: string, powershell?: boolean) => boolean }

test.each([
  'pnpm merge 81 82 | tail -5',
  'pnpm merge 81 2>&1 | tail',
  'pnpm merge 81 |& tail',
  'pnpm merge 81 --dry-run | cat',
  'pnpm run deploy | tee deploy.log',
  'pnpm --silent run deploy 2>&1 | grep live',
  'pnpm -C D:/Tack merge 81 | tail',
  'cd /d/Tack && pnpm merge 81 | tail; echo $?',
  'FORCE_COLOR=0 timeout 600 pnpm merge 81 | tail',
  '(pnpm merge 81; echo done) | tail',
  '{ pnpm merge 81; } 2>&1 | tail',
  'echo "$(pnpm merge 81 | tail -1)"',
  'pnpm merge 81 \\\n  82 | tail',
  'node scripts/merge.ts 81 | tail',
  "cat <<'EOF'\nit's text\nEOF\npnpm merge 81 | tail",
])('refuses %j', (command) => expect(hidesExit(command)).toBe(true))

test.each([
  'pnpm merge 81 82; echo "merge exit $?"',
  'pnpm merge 81 > merge.log 2>&1; tail merge.log',
  'pnpm merge 81 || echo failed | tail',
  'echo y | pnpm merge 81',
  'git log | head; pnpm merge 81',
  'pnpm deploy:hold "wait" | cat',
  'pnpm run deploy:release | cat',
  'pnpm shots /issues | grep merge',
  'grep -rn "pnpm merge" docs | head',
  'echo pnpm merge 81 | cat',
  "echo 'pnpm merge 81 | tail' | cat",
  'git log --grep "pnpm run deploy | tail" | head',
  '# pnpm merge 81 | tail\nls',
  'cat scripts/merge.ts | head -50',
  "cat <<'EOF' > notes.md\nDon't: pnpm merge 81 | tail\nEOF",
  'git commit -m "$(cat <<\'EOF\'\nRefuse "pnpm merge 1 | tail" (TCK-308)\n\npnpm run deploy | tail too: it\'s the same\nEOF\n)" | cat',
])('lets through %j', (command) => expect(hidesExit(command)).toBe(false))

test('reads PowerShell too, with its here-strings and backticks', () => {
  expect(hidesExit('pnpm merge 81 | Select-Object -Last 5', true)).toBe(true)
  expect(hidesExit('& pnpm run deploy 2>&1 | Tee-Object C:\\log.txt', true)).toBe(true)
  expect(hidesExit('pnpm merge 81 `\n  82 | Out-String', true)).toBe(true)
  expect(hidesExit("git commit -m @'\nIt's \"pnpm merge 1\"\npnpm merge 1 | tail\n'@ | Out-Null", true)).toBe(false)
  expect(hidesExit('pnpm merge 81; "exit $LASTEXITCODE"', true)).toBe(false)
})

test('as Claude Code runs it: exit 2 with the reason for a refusal, silence for the rest', () => {
  const run = (tool_name: string, command: string) => {
    const { status, stderr } = spawnSync(process.execPath, [fileURLToPath(file)], {
      input: JSON.stringify({ tool_name, tool_input: { command } }),
      encoding: 'utf8',
      // The oracle gap check's own NODE_OPTIONS makes Node print a deprecation warning on stderr.
      env: { ...process.env, NODE_OPTIONS: '' },
      windowsHide: true,
    })
    return { status, stderr }
  }
  const refused = run('Bash', 'pnpm merge 81 | tail')
  expect(refused.status).toBe(2)
  expect(refused.stderr).toContain('Run it on its own')
  expect(run('PowerShell', 'pnpm merge 81')).toEqual({ status: 0, stderr: '' })
})
