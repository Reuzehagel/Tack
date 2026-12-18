// This checkout's dev server: the port `pnpm worktree:setup` chose (in .dev-port), else 5173. TACK_URL overrides it.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const devPortFile = new URL('../.dev-port', import.meta.url)

// The ports worktrees choose from; the main checkout keeps 5173. Each has a `tack-<port>` entry in .claude/launch.json.
export const worktreePorts = Array.from({ length: 26 }, (_, i) => 5174 + i)

export function devUrl() {
  if (process.env.TACK_URL) return process.env.TACK_URL
  const port = existsSync(devPortFile) ? readFileSync(devPortFile, 'utf8').trim() : '5173'
  return `http://localhost:${port}`
}

// Claims a port for the checkout at `root` with a lock file in `locks` (the git directory all checkouts share), created
// exclusively, so setups running at the same time can't both pick it. The lock holds the checkout's path; the lock of a
// checkout that's no longer among `checkouts` is taken over.
export function claimPort(locks: string, root: string, checkouts: string[], port: number): boolean {
  const lock = resolve(locks, `dev-port-${port}`)
  if (create(lock, root)) return true
  const holder = read(lock)
  if (holder === root) return true
  // Empty: another setup created it and hasn't written its path yet.
  if (!holder || checkouts.includes(holder)) return false
  // Only one setup at a time takes over a stale lock, so two can't each remove it and then both create theirs.
  // shortcut: a setup killed between these two lines leaves the .takeover file and that port unclaimable; delete it.
  const takeover = `${lock}.takeover`
  if (!create(takeover, root)) return false
  try {
    if (read(lock) === holder) unlinkSync(lock)
  } finally {
    unlinkSync(takeover)
  }
  return claimPort(locks, root, checkouts, port)
}

function create(file: string, content: string) {
  try {
    writeFileSync(file, content, { flag: 'wx' })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    return false
  }
}

// Undefined when it's gone: another setup took it over just now.
function read(file: string) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
