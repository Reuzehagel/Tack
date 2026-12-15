// pnpm worktree:setup: makes a git worktree of Tack ready to run on its own, as the main checkout is: installs, applies
// the migrations and the sample data to this worktree's own local database, gives Ada a password (dev-login), and picks
// a dev server port no other checkout holds (5174-5179; the main checkout keeps 5173). The port goes in .dev-port, which
// fake-github and `pnpm tack --local` read, and has its own config in .claude/launch.json (`tack-<port>`).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { devPortFile } from './dev-port.ts'

const ports = [5174, 5175, 5176, 5177, 5178, 5179]

const free = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })

// The ports other checkouts of this repository already chose.
const taken = execFileSync('git', ['worktree', 'list', '--porcelain'], { encoding: 'utf8' })
  .split('\n')
  .filter((line) => line.startsWith('worktree '))
  .map((line) => resolve(line.slice('worktree '.length), '.dev-port'))
  .filter((file) => existsSync(file) && file !== resolve(fileURLToPath(devPortFile)))
  .map((file) => Number(readFileSync(file, 'utf8').trim()))

for (const step of ['install', 'db:migrate', 'db:seed', 'dev-login']) {
  console.log(`\n> pnpm ${step}`)
  if (spawnSync('pnpm', [step], { stdio: 'inherit', shell: true }).status !== 0) process.exit(1)
}

let port = existsSync(devPortFile) ? Number(readFileSync(devPortFile, 'utf8').trim()) : undefined
if (!port) {
  for (const candidate of ports) {
    if (!taken.includes(candidate) && (await free(candidate))) {
      port = candidate
      break
    }
  }
  if (!port) throw new Error(`Ports ${ports.join(', ')} are all taken by other checkouts: remove a stale .dev-port`)
  writeFileSync(devPortFile, `${port}\n`)
}
console.log(`\nReady. Dev server: preview_start "tack-${port}" (http://localhost:${port}).`)
