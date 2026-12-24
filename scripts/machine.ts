// pnpm machine: what this computer still needs to work on Tack, a line per tool or sign-in with how to get it. Reads
// only; exits 1 when something is missing. And prepareMachine, which pnpm merge and pnpm run deploy start with, so they
// run the same from any shell and with several GitHub accounts signed in (TCK-321).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { findBrowser } from './shots.ts'

// The folder holding Git for Windows' own sh, from `git --exec-path` (<git>/ucrt64/libexec/git-core): its installer puts
// only git on PATH, so sh is there in Git Bash and in git's hooks but not in PowerShell.
export function gitShFolder(execPath: string, exists: (path: string) => boolean = existsSync) {
  for (let folder = execPath; folder !== dirname(folder); folder = dirname(folder)) {
    if (exists(join(folder, 'bin', 'sh.exe'))) return join(folder, 'bin')
  }
  return undefined
}

// The account in a GitHub remote's address, https or ssh.
export const ownerOf = (remote: string) => /github\.com[/:]([^/]+)\//.exec(remote)?.[1]

const output = (command: string, args: string[]) => {
  try {
    return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return undefined
  }
}
const hasSh = () => spawnSync('sh', ['-c', 'exit 0']).status === 0

// Changes this process and what it starts, never the computer's settings.
export function prepareMachine() {
  if (process.platform === 'win32' && !hasSh()) {
    const folder = gitShFolder(output('git', ['--exec-path']) ?? '')
    if (folder) process.env.PATH = `${process.env.PATH}${delimiter}${folder}`
  }
  // gh and git's pushes both read GH_TOKEN. Without the owner's account signed in (a contributor's clone), whichever
  // account is active stays.
  if (!process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
    const owner = ownerOf(output('git', ['remote', 'get-url', 'origin']) ?? '')
    const token = owner && output('gh', ['auth', 'token', '--user', owner])
    if (token) process.env.GH_TOKEN = token
  }
}

if (import.meta.main) {
  prepareMachine()
  const succeeds = (...script: string[]) => output(process.execPath, script) !== undefined
  const canPush = /ADMIN|MAINTAIN|WRITE/.test(output('gh', ['repo', 'view', '--json', 'viewerPermission']) ?? '')
  const checks: [name: string, ok: boolean, fix: string][] = [
    ['Node 26 or newer', Number(process.versions.node.split('.')[0]) >= 26, 'install it from https://nodejs.org'],
    ['sh, for the git hooks, merging and deploying', hasSh(), 'install Git for Windows: https://git-scm.com'],
    ['Edge or Chrome, for pnpm shots and pnpm smoke', !!findBrowser(), 'install one, or set SHOTS_BROWSER to its path'],
    ['the git hooks', output('git', ['config', 'core.hooksPath']) === '.githooks', 'pnpm install'],
    ['local secrets (.dev.vars)', existsSync('.dev.vars'), 'pnpm db:migrate, pnpm db:seed, then pnpm dev-login'],
    ['GitHub with push access, for merging', canPush, 'gh auth login as the account that owns the repository; it can sit beside another'],
    ['Cloudflare, for deploying', succeeds('scripts/cloudflare.ts', 'pending'), 'pnpm exec cf auth login'],
    [
      'your agent on tack.utilo.dev, for merging',
      succeeds('scripts/tack.ts', 'api', 'GET', 'api/questions'),
      'in its Settings → Agents, add an agent for this computer and run the command it shows',
    ],
  ]
  for (const [name, ok, fix] of checks) console.log(ok ? `ok       ${name}` : `MISSING  ${name}: ${fix}`)
  process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1
}
