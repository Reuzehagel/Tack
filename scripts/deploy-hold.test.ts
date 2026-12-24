import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { catchUp, markCommented, placeHold, readHold, refusal, releaseHold } from './deploy-hold.ts'

// Starting a process takes ten times as long while other work fills every core, and the first test starts about 20.
vi.setConfig({ testTimeout: 60_000 })

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })

const folder = () => {
  const root = mkdtempSync(join(tmpdir(), 'deploy-hold-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  return root
}

// A checkout whose origin is `origin.git` beside it. Its config is written as a file: each git process costs a second
// when the whole gate runs.
function checkout(root: string, name: string) {
  const cwd = join(root, name)
  git(root, 'init', '-q', name)
  appendFileSync(
    join(cwd, '.git', 'config'),
    `[user]\nname = ${name}\nemail = ${name}@example.test\n[commit]\ngpgsign = false\n[core]\nhooksPath = none\n[remote "origin"]\nurl = ../origin.git\n`,
  )
  return cwd
}
const commit = (cwd: string, subject: string) => git(cwd, 'commit', '-q', '--allow-empty', '-m', subject)

test('a hold placed on one machine stops the other, keeps its reason, and lasts until either releases it', () => {
  const root = folder()
  git(root, 'init', '-q', '--bare', 'origin.git')
  const [desktop, laptop] = [checkout(root, 'desktop'), checkout(root, 'laptop')]
  commit(desktop, 'Shipped')

  placeHold('Nick wants to look first', desktop)
  expect(() => placeHold('Second', laptop)).toThrow('Already held by desktop: Nick wants to look first')
  expect(releaseHold(laptop)).toEqual({ reason: 'Nick wants to look first', by: 'desktop' })
  expect(readHold(desktop)).toBeNull()
})

test('an origin that can’t be asked throws instead of reading as no hold', () => {
  const alone = checkout(folder(), 'alone')
  expect(() => readHold(alone)).toThrow()
})

test('a refused deploy names who, why and the commits that wait', () => {
  const cwd = checkout(folder(), 'desktop')
  commit(cwd, 'Shipped')
  git(cwd, 'tag', 'deployed')
  commit(cwd, 'Calendar view')
  const said = refusal({ reason: 'Not yet', by: 'Nick' }, cwd)
  expect(said).toContain('held by Nick: Not yet')
  expect(said).toContain('Calendar view')
  expect(said).not.toContain('Shipped')
})

test('the machine that deploys next goes on where the last one left off, and an older checkout is refused (TCK-320)', () => {
  const root = folder()
  git(root, 'init', '-q', '--bare', 'origin.git')
  const [desktop, laptop] = [checkout(root, 'desktop'), checkout(root, 'laptop')]
  const at = (cwd: string, ref: string) => git(cwd, 'rev-parse', ref).trim()
  // As in Nick's own git config, where a plain fetch deletes what origin doesn't have.
  for (const cwd of [desktop, laptop]) appendFileSync(join(cwd, '.git', 'config'), '[fetch]\nprune = true\npruneTags = true\n')

  // Both markers stay when origin has neither yet.
  commit(desktop, 'First')
  git(desktop, 'tag', 'deployed')
  git(desktop, 'update-ref', 'refs/commented', 'HEAD')
  catchUp(desktop)
  expect([at(desktop, 'deployed'), at(desktop, 'refs/commented')]).toEqual([at(desktop, 'HEAD'), at(desktop, 'HEAD')])
  git(desktop, 'push', '-q', 'origin', 'HEAD:refs/heads/main', 'deployed')
  markCommented(desktop)
  git(laptop, 'pull', '-q', 'origin', 'main')
  catchUp(laptop)

  // The desktop deploys again, twice as far as the laptop knows.
  commit(desktop, 'Second')
  git(desktop, 'tag', '-f', 'deployed')
  git(desktop, 'push', '-qf', 'origin', 'HEAD:refs/heads/main', 'deployed')
  markCommented(desktop)
  expect(() => catchUp(laptop)).toThrow(/older than what's live \(\w+ Second\)/)

  git(laptop, 'fetch', '-q', '--no-tags', 'origin', 'main')
  git(laptop, 'merge', '-q', '--ff-only', 'FETCH_HEAD')
  commit(laptop, 'Third')
  catchUp(laptop)
  expect(git(laptop, 'log', '--format=%s', 'refs/commented..HEAD').trim()).toBe('Third')
  expect(at(laptop, 'deployed')).toBe(at(desktop, 'HEAD'))
})
