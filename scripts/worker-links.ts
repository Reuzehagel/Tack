// node scripts/worker-links.ts <file> [--branch <name>]: prints which Tack issues a commit message, PR title or body
// will link once GitHub sees it ("links: TCK-4, TCK-12"), by the Worker's own keysIn, so a key named in passing shows
// before it's pushed. The commit-msg hook runs it on every commit; the review skill on a PR body before `gh pr create`.
// It never fails: without the project keys (no tack MCP server, offline, no cache yet) it prints nothing. The keys come
// from tack.utilo.dev through `pnpm tack` and are kept for a day in the git dir.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { keysIn } from '../worker/github.ts'

type Project = { key: string; formerKeys: string[] }

// A commit message's `#` lines are git's own help text, which never reaches GitHub.
// A key only the branch names gets its own warning line: a branch's keys move their issues, and a wrong number in a
// branch name is easy to miss.
export const linksLine = (text: string, projectKeys: string[], branch = '') => {
  const message = text.replace(/^#.*$/gm, '')
  const keys = keysIn(message, projectKeys, branch)
  const named = new Set(keysIn(message, projectKeys))
  const branchOnly = keysIn('', projectKeys, branch).filter((key) => !named.has(key))
  const line = keys.length === 0 ? 'links: no issues' : `links: ${keys.join(', ')}`
  return branchOnly.length === 0 ? line : `${line}\nlinks: the branch ${branch} moves ${branchOnly.join(', ')}, which the message doesn't name`
}

const DAY_MS = 24 * 60 * 60 * 1000

function projectKeys(): string[] {
  const cache = join(
    execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim(),
    'tack-project-keys',
  )
  if (existsSync(cache) && Date.now() - statSync(cache).mtimeMs < DAY_MS) return JSON.parse(readFileSync(cache, 'utf8')) as string[]
  try {
    const out = execFileSync(process.execPath, ['scripts/tack.ts', 'api', 'GET', 'api/issues'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    })
    const keys = (JSON.parse(out) as { projects: Project[] }).projects.flatMap((project) => [project.key, ...project.formerKeys])
    writeFileSync(cache, JSON.stringify(keys))
    return keys
  } catch {
    return existsSync(cache) ? (JSON.parse(readFileSync(cache, 'utf8')) as string[]) : []
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--branch')
  const branch = at === -1 ? '' : (args.splice(at, 2)[1] ?? '')
  try {
    const keys = projectKeys()
    if (args[0] && keys.length > 0) console.log(linksLine(readFileSync(args[0], 'utf8'), keys, branch))
  } catch {
    // Never in the way of a commit.
  }
}
