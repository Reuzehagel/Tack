import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'

// A GitHub pull request that mentions an issue's key, as its latest webhook delivery described it.
export type PullRequest = { repo: string; number: number; title: string; url: string; state: 'open' | 'closed' | 'merged'; author: string }

// Each issue's pull requests once its page has shown them.
const lists = new Map<number, PullRequest[]>()
const listeners = new Set<() => void>()

async function load(number: number) {
  try {
    lists.set(number, await api<PullRequest[]>(`/api/issues/${number}/pull-requests`))
    listeners.forEach((listener) => listener())
  } catch (error) {
    toast("Couldn't load the pull requests", { description: (error as Error).message })
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Loads again whenever `version` changes: pass the issue's updatedAt, which a merge moving it to Done changes.
// undefined until the first load finishes.
export function usePullRequests(number: number, version: string) {
  useEffect(() => {
    load(number)
  }, [number, version])
  return useSyncExternalStore(subscribe, () => lists.get(number))
}
