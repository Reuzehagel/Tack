import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { placeHold, readHold, refusal, releaseHold } from './deploy-hold.ts'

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

// About 20 git processes, so more time than the default when the gate's other steps run beside it.
test('a hold placed on one machine stops the other, keeps its reason, and lasts until either releases it', { timeout: 60_000 }, () => {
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
