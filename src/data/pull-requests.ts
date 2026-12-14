import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'

// A GitHub pull request that mentions an issue's key, as its latest webhook delivery described it. authorId: the Tack
// person whose linked GitHub account opened it (Preferences → Connections), or null. review: changes requested wins
// over approved. checks: the checks and statuses on its head commit, null while there are none.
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
  checks: 'passing' | 'running' | 'failing' | null
}

// A pushed commit whose message mentions the issue: its title (the message's first line) and its author's GitHub name.
export type Commit = { repo: string; sha: string; message: string; url: string; author: string | null; authorId: string | null; pushedAt: string }

export type GitHubLinks = { pullRequests: PullRequest[]; commits: Commit[] }

// Each issue's pull requests and commits once its page has shown them.
const lists = new Map<number, GitHubLinks>()
const listeners = new Set<() => void>()

async function load(number: number) {
  try {
    const [pullRequests, commits] = await Promise.all([
      api<PullRequest[]>(`/api/issues/${number}/pull-requests`),
      api<Commit[]>(`/api/issues/${number}/commits`),
    ])
    lists.set(number, { pullRequests, commits })
    listeners.forEach((listener) => listener())
  } catch (error) {
    toast("Couldn't load the pull requests", { description: (error as Error).message })
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Loads again whenever `version` changes: pass the issue's updatedAt, which a pull request moving it changes.
// shortcut: a review or a check doesn't change the issue, so they show on the next open; poll if that's too late.
// undefined until the first load finishes.
export function usePullRequests(number: number, version: string) {
  useEffect(() => {
    load(number)
  }, [number, version])
  return useSyncExternalStore(subscribe, () => lists.get(number))
}
