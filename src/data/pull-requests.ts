import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'
import { useLiveIssue } from './live'

// A GitHub pull request that mentions an issue's key, as its latest webhook delivery described it. authorId: the Tack
// person whose linked GitHub account opened it (Preferences → Connections), or null. review: changes requested wins
// over approved. reviewers: each standing review, oldest first. checks: the checks and statuses on its head commit, null
// while there are none.
export type PullRequest = {
  repo: string
  number: number
  title: string
  url: string
  state: 'open' | 'closed' | 'merged'
  author: string
  authorId: string | null
  draft: boolean
  review: 'approved' | 'changes_requested' | null
  reviewers: Reviewer[]
  checks: 'passing' | 'running' | 'failing' | null
}

// A reviewer's latest review that still stands (a dismissed one doesn't): their GitHub login, whether it's a bot (an
// agent like Claude or Codex), and the Tack person whose linked GitHub account it is, or null.
export type Reviewer = { login: string; state: 'approved' | 'changes_requested' | 'commented'; bot: boolean; userId: string | null }

// A pushed commit whose message mentions the issue: its title (the message's first line) and its author's GitHub name.
export type Commit = { repo: string; sha: string; message: string; url: string; author: string | null; authorId: string | null; pushedAt: string }

// One check on a pull request's head commit: a check run's latest run or a commit status. url: its run on GitHub, when
// GitHub sent one. startedAt and completedAt: a check run's, null for a status or while GitHub hasn't said.
export type Check = {
  name: string
  state: 'passing' | 'running' | 'failing'
  url: string | null
  startedAt: string | null
  completedAt: string | null
}

// fixes: the pull request moves the issue (its key is in the title or branch, or after a closing word like "Fixes");
// otherwise it only mentions it, and never changes its status. checkList: each check, failing first, then running.
export type GitHubLinks = { pullRequests: (PullRequest & { fixes: boolean; checkList: Check[] })[]; commits: Commit[] }

// Each issue's pull requests and commits once its page has shown them.
const lists = new Map<number, GitHubLinks>()
const listeners = new Set<() => void>()

async function load(number: number) {
  try {
    const [pullRequests, commits] = await Promise.all([
      api<GitHubLinks['pullRequests']>(`/api/issues/${number}/pull-requests`),
      api<Commit[]>(`/api/issues/${number}/commits`),
    ])
    lists.set(number, { pullRequests, commits })
    listeners.forEach((listener) => listener())
  } catch (error) {
    toast('Couldn’t load the pull requests', { description: (error as Error).message })
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Loads an issue's links not yet shown, for preloadIssue in ./activity.
export const preloadPullRequests = (number: number) => lists.has(number) || load(number)

// Loads again whenever `version` changes: pass the issue's updatedAt, which a pull request moving it changes. A review
// or a check leaves it alone, so the server's push after each GitHub delivery loads it too.
// undefined until the first load finishes.
export function usePullRequests(number: number, version: string) {
  useEffect(() => {
    load(number)
  }, [number, version])
  useLiveIssue(number, load)
  return useSyncExternalStore(subscribe, () => lists.get(number))
}

// Squash-merges a pull request as Tack's GitHub App (TCK-63) and shows it merged at once; GitHub's merged delivery
// then moves the issues, which loads the list again. Resolves false, with a toast saying why, when it didn't merge.
export async function mergePullRequest(issue: number, pr: Pick<PullRequest, 'repo' | 'number'>) {
  try {
    await api('/api/github/pull-requests/merge', { method: 'POST', body: JSON.stringify({ repo: pr.repo, number: pr.number }) })
  } catch (error) {
    toast(`Couldn’t merge #${pr.number}`, { description: (error as Error).message })
    return false
  }
  const links = lists.get(issue)
  if (links) {
    lists.set(issue, {
      ...links,
      pullRequests: links.pullRequests.map((one) => (one.repo === pr.repo && one.number === pr.number ? { ...one, state: 'merged' } : one)),
    })
    listeners.forEach((listener) => listener())
  }
  return true
}
