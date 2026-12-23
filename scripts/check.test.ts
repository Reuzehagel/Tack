import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'
import { crlfFiles, fixCrlf } from './check.ts'

test('names the tracked files whose copy on disk has CRLF, and only those', () => {
  const eol = [
    'i/lf    w/lf    attr/text=auto eol=lf 	db/schema.sql',
    'i/lf    w/crlf  attr/text=auto eol=lf 	worker/inbox.ts',
    'i/-text w/-text attr/text=auto eol=lf 	public/icon.png',
    'i/lf    w/crlf  attr/text=auto eol=lf 	docs/a file.md',
    '',
  ].join('\n')
  expect(crlfFiles(eol)).toEqual(['worker/inbox.ts', 'docs/a file.md'])
})

test('CRLF files get LF, except those with uncommitted changes', () => {
  const repo = mkdtempSync(join(tmpdir(), 'check-crlf-'))
  onTestFinished(() => rmSync(repo, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], { cwd: repo })
  const write = (file: string, text: string) => writeFileSync(join(repo, file), text)
  const read = (file: string) => readFileSync(join(repo, file), 'utf8')
  git('init', '-q')
  write('.gitattributes', '* text=auto eol=lf\n')
  for (const file of ['é.md', 'edited.md', 'staged.md']) write(file, 'one\ntwo\n')
  git('add', '.')
  git('-c', 'commit.gpgsign=false', 'commit', '-qm', 'files')
  write('é.md', 'one\r\ntwo\r\n')
  write('edited.md', 'one\r\nmine\r\n')
  write('staged.md', 'one\r\nmine\r\n')
  git('add', 'staged.md')

  expect(fixCrlf(repo)).toEqual({ fixed: ['é.md'], skipped: ['edited.md', 'staged.md'] })
  expect(read('é.md')).toBe('one\ntwo\n')
  expect(read('edited.md')).toBe('one\r\nmine\r\n')
  expect(read('staged.md')).toBe('one\r\nmine\r\n')
})
