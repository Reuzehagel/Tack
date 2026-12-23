import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { crlfFiles, fixCrlf, takeTurn } from './check.ts'

// Starting a process takes ten times as long while other work fills every core, and the CRLF test starts seven.
vi.setConfig({ testTimeout: 60_000 })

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

test('a check waits while another holds the turn, goes ahead at the cap, and gets it once the other is killed', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'check-turn-'))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'gate', 'check.lock')
  const said: string[] = []
  const options = { poll: 10, log: (line: string) => said.push(line) }

  const script = `const { takeTurn } = await import(${JSON.stringify(new URL('./check.ts', import.meta.url).href)})
await takeTurn(${JSON.stringify(file)})
console.log('mine')
setInterval(() => {}, 1000)`
  const other = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] })
  onTestFinished(() => void other.kill())
  await once(other.stdout, 'data')

  const beside = await takeTurn(file, { ...options, cap: 50 })
  expect(said).toEqual([expect.stringContaining('waiting for the check'), expect.stringContaining('starting beside it')])
  beside()

  const waiting = takeTurn(file, options)
  other.kill()
  const endTurn = await waiting
  expect(said.at(-1)).toContain('my turn')

  // Ending the turn lets the next one in at once.
  endTurn()
  said.length = 0
  const next = await takeTurn(file, options)
  next()
  expect(said).toEqual([])
})
