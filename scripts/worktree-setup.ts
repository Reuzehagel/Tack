// pnpm worktree:setup: makes a git worktree of Tack ready to run on its own, as the main checkout is: installs, applies
// the migrations and the sample data to this worktree's own local database, gives Ada a password (dev-login), and picks
// a dev server port no other checkout holds, and sets git's merge settings (5174-5199; the main checkout keeps 5173). The port goes in .dev-port, which
// fake-github and `pnpm tack --local` read, and has its own config in .claude/launch.json (`tack-<port>`).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claimPort, devPortFile, worktreePorts } from './dev-port.ts'

// Free when nothing answers on it over IPv4 or IPv6: `cf dev` may listen on either, so binding one proves nothing.
const answers = (port: number, host: string) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ port, host })
    socket.once('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.once('error', () => resolve(false))
  })
const free = async (port: number) => !(await answers(port, '127.0.0.1')) && !(await answers(port, '::1'))

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const checkouts = execFileSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8' })
  .split('\n')
  .filter((line) => line.startsWith('worktree '))
  .map((line) => resolve(line.slice('worktree '.length)))

// The ports other checkouts of this repository already chose.
const taken = checkouts
  .map((checkout) => resolve(checkout, '.dev-port'))
  .filter((file) => existsSync(file) && file !== resolve(fileURLToPath(devPortFile)))
  .map((file) => Number(readFileSync(file, 'utf8').trim()))

const locks = resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim())

// Chosen before the slow steps below, so a setup running alongside sees the claim.
let port = existsSync(devPortFile) ? Number(readFileSync(devPortFile, 'utf8').trim()) : undefined
if (!port) {
  for (const candidate of worktreePorts) {
    if (!taken.includes(candidate) && (await free(candidate)) && claimPort(locks, root, checkouts, candidate)) {
      port = candidate
      break
    }
  }
  if (!port)
    throw new Error(
      `Ports ${worktreePorts[0]}-${worktreePorts.at(-1)} are all taken by other checkouts: remove a stale .dev-port, or its lock in ${locks}`,
    )
  writeFileSync(devPortFile, `${port}\n`)
}

// Conflicts show the common ancestor, and a resolution git has seen once it replays. Written to the repository's shared
// config, so every checkout gets them.
execFileSync('git', ['config', 'merge.conflictStyle', 'zdiff3'])
execFileSync('git', ['config', 'rerere.enabled', 'true'])

// Safe to run again: migrations and seeds apply only what's new, and an existing .dev.vars keeps its password.
const steps = ['install', 'db:migrate', 'db:seed', ...(existsSync('.dev.vars') ? [] : ['dev-login'])]
for (const step of steps) {
  console.log(`\n> pnpm ${step}`)
  if (spawnSync('pnpm', [step], { stdio: 'inherit', shell: true }).status !== 0) process.exit(1)
}

console.log(`\nReady. Dev server: preview_start "tack-${port}" (http://localhost:${port}).`)
