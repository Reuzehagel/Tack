import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'

// With two other checks running, one git spawn takes up to 3 s and the setup makes about 20; still finite, so a hang fails.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

// Run inside the pre-commit hook, git's GIT_INDEX_FILE and GIT_DIR would point these repositories at Tack's own.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

const script = fileURLToPath(new URL('./migration-numbers.ts', import.meta.url))
let root: string
let work: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: work, encoding: 'utf8', stdio: 'pipe' }).trim()
const commit = (file: string, text: string) => {
  writeFileSync(join(work, file), text)
  git('add', file)
  git('commit', '--quiet', '--no-verify', '-m', file)
}
// The hook's exit code and what it printed.
const hook = (...args: string[]) => {
  try {
    return { code: 0, out: execFileSync('node', [script, ...args], { cwd: work, encoding: 'utf8', stdio: 'pipe' }) }
  } catch (error) {
    const failed = error as { status: number; stdout: string }
    return { code: failed.status, out: failed.stdout }
  }
}

// origin/main has 0001 and 0002; the feature branch forked at 0001.
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'migration-numbers-'))
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'main', join(root, 'origin.git')])
  execFileSync('git', ['clone', '--quiet', join(root, 'origin.git'), join(root, 'work')], { stdio: 'pipe' })
  work = join(root, 'work')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('checkout', '--quiet', '-b', 'main')
  mkdirSync(join(work, 'migrations'))
  commit('migrations/0001_a.sql', 'CREATE TABLE a (id INTEGER);\n')
  git('push', '--quiet', 'origin', 'main')
  git('checkout', '--quiet', '-b', 'feature')
  commit('feature.txt', 'work\n')
  git('checkout', '--quiet', 'main')
  commit('migrations/0002_b.sql', 'CREATE TABLE b (id INTEGER);\n')
  git('push', '--quiet', 'origin', 'main')
  git('checkout', '--quiet', 'feature')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))
afterEach(() => {
  git('reset', '--quiet', '--merge')
  git('reset', '--quiet', '--hard', 'feature')
  git('clean', '--quiet', '-fd')
})

test("merging main into a branch passes, though it stages main's new migration as added", () => {
  git('merge', '--quiet', '--no-commit', '--no-ff', 'origin/main')
  expect(git('diff', '--cached', '--name-only', '--diff-filter=A')).toBe('migrations/0002_b.sql')
  expect(hook()).toEqual({ code: 0, out: '' })
})

test("a migration of the branch's own, under a number main already has, is refused with the next free one", () => {
  git('merge', '--quiet', '--no-commit', '--no-ff', 'origin/main')
  writeFileSync(join(work, 'migrations/0002_c.sql'), 'CREATE TABLE c (id INTEGER);\n')
  git('add', 'migrations/0002_c.sql')
  const { code, out } = hook()
  expect(code).toBe(1)
  expect(out).toContain('migrations/0002_c.sql: 2 is taken by migrations/0002_b.sql')
  expect(out).toContain('Rename to the next free number, 0003.')
})

test("a file named like main's new migration but with other content is still refused", () => {
  writeFileSync(join(work, 'migrations/0002_b.sql'), 'CREATE TABLE b (id TEXT);\n')
  git('add', 'migrations/0002_b.sql')
  const { code, out } = hook()
  expect(code).toBe(1)
  expect(out).toContain('migrations/0002_b.sql: main already reaches 2')
})

test('--next prints the number after every branch and every file on disk', () => {
  expect(hook('--next')).toEqual({ code: 0, out: '0003\n' })
  writeFileSync(join(work, 'migrations/0007_d.sql'), 'CREATE TABLE d (id INTEGER);\n')
  expect(hook('--next')).toEqual({ code: 0, out: '0008\n' })
})
