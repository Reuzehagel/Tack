// node scripts/gate-stamp.ts <gate> [command…]: runs the command unless the tree on disk already passed <gate>, and
// stamps that tree when the command passes; with no command, exits 0 only when the tree already passed. One change
// meets the same gate up to three times (the pre-commit hook, `pnpm merge` on it squashed onto main, `pnpm run deploy`
// on main), often on the very same tree. Stamps are git tree hashes, one file per gate in the git common dir, which
// every worktree shares and no commit carries. `pnpm oracles` stamps the `oracles` gate itself (scripts/oracles.ts).
// The tree on disk is every file but the ignored ones, staged or not: a run checks what's on disk, so one before
// `git add -A` counts for the commit after it. Ignored files (node_modules, .dev.vars) and the toolchain aren't part of
// it: a stamp says the tree passed with whatever was installed then, which is enough for a local gate whose lockfile
// is in the tree.
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const git = (cwd: string, args: string[], env = process.env) =>
  execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// `git add -A` into a copy of the index (in a hook, the one being committed: git points GIT_INDEX_FILE at it), so the
// real index is untouched and the copy's stat cache spares hashing unchanged files.
export const diskTree = (cwd: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-stamp-'))
  try {
    const index = git(cwd, ['rev-parse', '--path-format=absolute', '--git-path', 'index'])
    const copy = join(dir, 'index')
    if (existsSync(index)) copyFileSync(index, copy)
    const env = { ...process.env, GIT_INDEX_FILE: copy }
    git(cwd, ['add', '-A'], env)
    return git(cwd, ['write-tree'], env)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const stampFile = (cwd: string, gate: string) => join(git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']), 'tack-gate', gate)

const stamps = (file: string) => {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(Boolean)
  } catch {
    return []
  }
}

export const isStamped = (cwd: string, gate: string, tree: string) => stamps(stampFile(cwd, gate)).includes(tree)

// shortcut: two gates stamping at once can drop one stamp, which only costs a rerun; lock the file if that shows up.
export const stamp = (cwd: string, gate: string, tree: string) => {
  const file = stampFile(cwd, gate)
  mkdirSync(dirname(file), { recursive: true })
  const kept = [...stamps(file).filter((t) => t !== tree), tree].slice(-100)
  writeFileSync(file, `${kept.join('\n')}\n`)
}

if (import.meta.main) {
  const [gate, ...command] = process.argv.slice(2)
  if (!gate) {
    console.error('usage: node scripts/gate-stamp.ts <gate> [command…]')
    process.exit(2)
  }
  const cwd = process.cwd()
  const tree = diskTree(cwd)
  if (isStamped(cwd, gate, tree)) {
    console.log(`${gate}: skipped, tree ${tree.slice(0, 7)} already passed it`)
    process.exit(0)
  }
  if (command.length === 0) process.exit(1)
  const { status } = spawnSync(command.join(' '), { shell: true, stdio: 'inherit' })
  // A file edited while the command ran means it may not have checked the tree read before it.
  if (status === 0 && diskTree(cwd) === tree) stamp(cwd, gate, tree)
  process.exit(status ?? 1)
}
