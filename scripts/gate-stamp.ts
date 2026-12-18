// node scripts/gate-stamp.ts <gate> <command…>: runs the command unless the tree on disk already passed <gate>, and
// stamps that tree when the command passes. One change meets the same gate up to three times (the pre-commit hook,
// `pnpm merge` on it squashed onto main, `pnpm run deploy` on main), often on the very same tree. Stamps are git tree
// hashes, one file per gate in the git common dir, which every worktree shares and no commit carries.
// A tree is only "on disk" when the files match the index exactly: no unstaged change and no untracked file. Ignored
// files (node_modules, .dev.vars) and the toolchain aren't part of it: a stamp says the tree passed with whatever was
// installed then, which is enough for a local gate whose lockfile is in the tree.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// The index's tree (in a hook, the tree being committed: git points GIT_INDEX_FILE at it), or null when the files on
// disk differ from it.
export const diskTree = (cwd: string): string | null => {
  const changes = git(cwd, 'status', '--porcelain', '--untracked-files=all').split('\n').filter(Boolean)
  return changes.every((line) => line[1] === ' ') ? git(cwd, 'write-tree') : null
}

const stampFile = (cwd: string, gate: string) => join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'tack-gate', gate)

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
  if (!gate || command.length === 0) {
    console.error('usage: node scripts/gate-stamp.ts <gate> <command…>')
    process.exit(2)
  }
  const cwd = process.cwd()
  const tree = diskTree(cwd)
  if (tree && isStamped(cwd, gate, tree)) {
    console.log(`${gate}: skipped, tree ${tree.slice(0, 7)} already passed it`)
    process.exit(0)
  }
  const { status } = spawnSync(command.join(' '), { shell: true, stdio: 'inherit' })
  // A file edited while the command ran means it may not have checked the tree read before it.
  if (status === 0 && tree && diskTree(cwd) === tree) stamp(cwd, gate, tree)
  process.exit(status ?? 1)
}
