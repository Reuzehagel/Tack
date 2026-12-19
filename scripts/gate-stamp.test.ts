import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { diskTree, isStamped, stamp } from './gate-stamp.ts'

// With two other checks running, one git spawn takes up to 3 s and a test here makes about 24; still finite, so a hang fails.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

// Run inside the pre-commit hook, git's GIT_INDEX_FILE and GIT_DIR would point these repositories at Tack's own.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

let repo: string
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
const write = (file: string, text: string) => writeFileSync(join(repo, file), text)
// The repository is made once and each test gets a copy, two git spawns fewer per test.
let template: string
beforeAll(() => {
  template = repo = mkdtempSync(join(tmpdir(), 'gate-stamp-'))
  git('init', '--quiet')
  write('.gitignore', 'node_modules\n')
  write('a.ts', 'a')
  git('add', '.')
})
afterAll(() => rmSync(template, { recursive: true, force: true }))
beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'gate-stamp-'))
  cpSync(template, repo, { recursive: true })
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

test('the tree on disk is the index, staged changes included', () => {
  const before = diskTree(repo)
  write('a.ts', 'b')
  git('add', 'a.ts')
  expect(diskTree(repo)).toBe(git('write-tree'))
  expect(diskTree(repo)).not.toBe(before)
})

test('an ignored file leaves the tree on disk', () => {
  write('node_modules', 'x')
  expect(diskTree(repo)).toBe(git('write-tree'))
})

test('unstaged changes and untracked files are in the tree on disk, which is the tree `git add -A` then commits', () => {
  const index = git('write-tree')
  write('a.ts', 'b')
  write('b.test.ts', 'b')
  const tree = diskTree(repo)
  expect(tree).not.toBe(index)
  expect(git('write-tree')).toBe(index)
  git('add', '-A')
  expect(git('write-tree')).toBe(tree)
})

test('a stamp names one tree and one gate, and every worktree sees it', () => {
  const tree = diskTree(repo)
  expect(isStamped(repo, 'check', tree)).toBe(false)
  stamp(repo, 'check', tree)
  expect(isStamped(repo, 'check', tree)).toBe(true)
  expect(isStamped(repo, 'oracles', tree)).toBe(false)

  write('a.ts', 'b')
  git('add', 'a.ts')
  expect(isStamped(repo, 'check', diskTree(repo))).toBe(false)

  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--quiet', '-m', 'b')
  const other = join(repo, 'other')
  git('worktree', 'add', '--quiet', '--detach', other)
  expect(isStamped(other, 'check', diskTree(other))).toBe(false)
  stamp(other, 'check', diskTree(other))
  expect(isStamped(repo, 'check', git('write-tree'))).toBe(true)
})

test('the newest 100 stamps are kept', () => {
  const oldest = '0'.repeat(40)
  const newest = 'f'.repeat(40)
  const trees = Array.from({ length: 99 }, (_, i) => (i + 1).toString(16).padStart(40, '0'))
  mkdirSync(join(repo, '.git', 'tack-gate'))
  write('.git/tack-gate/check', [oldest, ...trees].join('\n'))
  stamp(repo, 'check', newest)
  expect(isStamped(repo, 'check', oldest)).toBe(false)
  expect(isStamped(repo, 'check', newest)).toBe(true)
})
