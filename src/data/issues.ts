import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'

// Mirrored by worker/issue-input.ts and the CHECKs in migrations/0001_issues.sql.
export type Status = 'backlog' | 'todo' | 'in-progress' | 'done' | 'canceled'
export type Priority = 'none' | 'urgent' | 'high' | 'medium' | 'low'
export type Person = { id: string; name: string }
export type LabelColor = 'red' | 'orange' | 'green' | 'blue' | 'purple' | 'gray'
export type Label = { name: string; color: LabelColor }

export type Issue = {
  number: number
  title: string
  description: string
  status: Status
  priority: Priority
  assigneeId: string | null
  labels: string[]
  createdAt: string
  updatedAt: string
}

export type IssueFields = Pick<Issue, 'title' | 'description' | 'status' | 'priority' | 'assigneeId'>

export const statusOrder: Status[] = ['in-progress', 'todo', 'backlog', 'done', 'canceled']

// shortcut: people are fixed until there's auth (Cloudflare Access); assignee_id stores these ids.
export const people: Person[] = [
  { id: 'ada', name: 'Ada Lovelace' },
  { id: 'grace', name: 'Grace Hopper' },
  { id: 'alan', name: 'Alan Turing' },
]

export const me = people[0]

export const issueKey = (issue: Pick<Issue, 'number'>) => `TCK-${issue.number}`

// The store: a copy of the server's issues, loaded on first use and changed optimistically.
type State = { status: 'loading' | 'ready' | 'error'; issues: Issue[]; labels: Label[] }

let state: State = { status: 'loading', issues: [], labels: [] }
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()

const commit = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${response.status})`)
  return body as T
}

function load() {
  loading ??= api<{ issues: Issue[]; labels: Label[] }>('/api/issues')
    .then(({ issues, labels }) => commit({ status: 'ready', issues, labels }))
    .catch((error: Error) => {
      commit({ status: 'error' })
      toast("Couldn't load issues", { description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (state.status === 'loading') load()
  return () => listeners.delete(listener)
}

const useStore = () => useSyncExternalStore(subscribe, () => state)

export const useIssues = () => useStore().issues
export const useIssuesStatus = () => useStore().status
export const useLabels = () => useStore().labels
export const useIssue = (number: number) => useIssues().find((issue) => issue.number === number)

// Created on the server first, since the issue number comes from there.
export async function createIssue(input: IssueFields) {
  const issue = await api<Issue>('/api/issues', { method: 'POST', body: JSON.stringify(input) })
  commit({ issues: [...state.issues, issue] })
  return issue
}

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
export async function updateIssue(number: number, patch: Partial<IssueFields>) {
  commit({ issues: state.issues.map((issue) => (issue.number === number ? { ...issue, ...patch } : issue)) })
  try {
    const saved = await api<Issue>(`/api/issues/${number}`, { method: 'PATCH', body: JSON.stringify(patch) })
    commit({ issues: state.issues.map((issue) => (issue.number === number ? saved : issue)) })
  } catch (error) {
    toast(`Couldn't update ${issueKey({ number })}`, { description: (error as Error).message })
    await load()
  }
}
