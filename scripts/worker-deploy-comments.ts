// The step of `pnpm run deploy` after the health check: one comment, through `pnpm tack` as whoever deploys, on each
// issue a shipped commit's message names (the commits since the previous `deployed` tag, which `git tag
// --create-reflog` keeps as deployed@{1}), with those commits' titles. A failure warns and exits 0: the deploy is live.
//   node scripts/worker-deploy-comments.ts [--dry-run] [<from>..<to>]   --dry-run prints each comment instead of posting it
import { execFileSync } from 'node:child_process'
import { keysIn } from '../worker/github.ts'

export type Commit = { message: string }
export type Issue = { number: number; key: string; formerKeys: string[]; status: string }
export type Project = { key: string; formerKeys: string[] }

// Per issue, oldest commit first: "Live" once it's closed, "Partly live" while it's open (more of it to come).
export function deployComments(commits: Commit[], issues: Issue[], projects: Project[], sha: string) {
  const projectKeys = projects.flatMap((project) => [project.key, ...project.formerKeys])
  const titles = new Map<Issue, string[]>()
  for (const { message } of commits) {
    const title = message.split('\n')[0]!
    for (const key of keysIn(message, projectKeys)) {
      const issue = issues.find((one) => one.key === key || one.formerKeys.includes(key))
      const list = issue && (titles.get(issue) ?? [])
      if (list && !list.includes(title)) titles.set(issue, [...list, title])
    }
  }
  return [...titles].map(([issue, list]) => {
    const open = issue.status !== 'done' && issue.status !== 'canceled'
    const lines = list.map((title) => `- ${title}`).join('\n')
    return { issue, body: `${open ? '**Partly live**' : 'Live'} on tack.utilo.dev since ${sha}:\n\n${lines}` }
  })
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const range = args.find((arg) => arg !== '--dry-run') ?? 'deployed@{1}..deployed'
  console.log() // ends the health check's JSON, which has no newline
  const run = (command: string, rest: string[]) => execFileSync(command, rest, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const tack = (...rest: string[]) => run(process.execPath, ['scripts/tack.ts', 'api', ...rest])
  try {
    const to = range.split('..')[1] || 'HEAD'
    const sha = run('git', ['rev-parse', '--short', to]).trim()
    const log = run('git', ['log', '--reverse', '--format=%B%x00', range])
    const commits = log
      .split('\0')
      .map((message) => ({ message: message.trim() }))
      .filter((commit) => commit.message)
    const { issues, projects } = JSON.parse(tack('GET', 'api/issues')) as { issues: Issue[]; projects: Project[] }
    for (const { issue, body } of deployComments(commits, issues, projects, sha)) {
      if (dryRun) {
        console.log(`--- ${issue.key}\n${body}`)
        continue
      }
      try {
        tack('POST', `api/issues/${issue.number}/comments`, JSON.stringify({ body }))
        console.log(`deploy-comments: commented on ${issue.key}`)
      } catch (error) {
        console.warn(`deploy-comments: no comment on ${issue.key}: ${(error as Error).message}`)
      }
    }
  } catch (error) {
    console.warn(`deploy-comments: no comments on what shipped (${range}): ${(error as Error).message}`)
  }
}
