// The step of `pnpm run deploy` after the health check: one comment, through `pnpm tack` as whoever deploys, on each
// issue a shipped commit's message names (the commits from the `commented` ref, where the last run left off, to the
// `deployed` tag: empty when the same commit is deployed again), with those commits' titles. A failure warns and exits
// 0: the deploy is live. Until `commented` exists, the range starts at the tag's previous position, deployed@{1}. Both
// come from origin as the deploy starts (scripts/deploy-hold.ts), so it doesn't matter which machine deployed last.
//   node scripts/worker-deploy-comments.ts [--dry-run] [<from>..<to>]   --dry-run prints each comment instead of posting it
import { execFileSync, spawnSync } from 'node:child_process'
import { keysIn } from '../worker/github.ts'
import { markCommented } from './deploy-hold.ts'
import { TRACKER_HOST } from './dev-port.ts'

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
    return { issue, body: `${open ? '**Partly live**' : 'Live'} on ${TRACKER_HOST} since ${sha}:\n\n${lines}` }
  })
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const given = args.find((arg) => arg !== '--dry-run')
  const hasCommented = spawnSync('git', ['rev-parse', '-q', '--verify', 'commented']).status === 0
  const range = given ?? `${hasCommented ? 'commented' : 'deployed@{1}'}..deployed`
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
    if (!dryRun && !given) {
      try {
        markCommented()
      } catch (error) {
        console.warn(`deploy-comments: posted, but origin doesn't know, so another machine's deploy repeats them: ${(error as Error).message}`)
      }
    }
  } catch (error) {
    console.warn(`deploy-comments: no comments on what shipped (${range}): ${(error as Error).message}`)
  }
}
