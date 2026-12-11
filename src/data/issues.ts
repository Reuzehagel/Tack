import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'

// Mirrored by worker/issue-input.ts and the CHECKs in migrations/0003_in_review_status.sql.
export type Status = 'backlog' | 'todo' | 'in-progress' | 'in-review' | 'done' | 'canceled'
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
  // Ids of the documents linked to it.
  documents: number[]
  createdAt: string
  updatedAt: string
}

export type IssueFields = Pick<Issue, 'title' | 'description' | 'status' | 'priority' | 'assigneeId'>

export const statusOrder: Status[] = ['in-review', 'in-progress', 'todo', 'backlog', 'done', 'canceled']

export const issueKey = (issue: Pick<Issue, 'number'>) => `TCK-${issue.number}`

// The store: a copy of the server's issues, loaded on first use and changed optimistically.
type State = { status: 'loading' | 'ready' | 'error'; issues: Issue[]; labels: Label[]; people: Person[] }

let state: State = { status: 'loading', issues: [], labels: [], people: [] }
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()

const commit = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

function load() {
  loading ??= api<{ issues: Issue[]; labels: Label[]; users: Person[] }>('/api/issues')
    .then(({ issues, labels, users }) => commit({ status: 'ready', issues, labels, people: users }))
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
// Everyone with an account, for assignees. Comes with the issues.
export const usePeople = () => useStore().people
export const useIssue = (number: number) => useIssues().find((issue) => issue.number === number)

// Created on the server first, since the issue number comes from there.
export async function createIssue(input: IssueFields) {
  const issue = await api<Issue>('/api/issues', { method: 'POST', body: JSON.stringify(input) })
  commit({ issues: [...state.issues, issue] })
  return issue
}

// One issue's changes go to the server one at a time, in order, so quick toggles can't land out of order.
const queues = new Map<number, { tail: Promise<unknown>; waiting: number }>()

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
// Resolves to whether the server saved it.
export function updateIssue(number: number, patch: Partial<IssueFields & Pick<Issue, 'labels' | 'documents'>>) {
  commit({ issues: state.issues.map((issue) => (issue.number === number ? { ...issue, ...patch } : issue)) })
  const queue = queues.get(number) ?? { tail: Promise.resolve(), waiting: 0 }
  queue.waiting++
  const run = queue.tail.then(async () => {
    try {
      const saved = await api<Issue>(`/api/issues/${number}`, { method: 'PATCH', body: JSON.stringify(patch) })
      // An older answer would undo changes still on their way, so only the last one in line is shown.
      if (queue.waiting === 1) commit({ issues: state.issues.map((issue) => (issue.number === number ? saved : issue)) })
      return true
    } catch (error) {
      toast(`Couldn't update ${issueKey({ number })}`, { description: (error as Error).message })
      await load()
      return false
    } finally {
      queue.waiting--
    }
  })
  queue.tail = run
  queues.set(number, queue)
  return run
}

// Created on the server first, which also picks its color. Throws the server's message, like a name already taken.
export async function createLabel(name: string) {
  const label = await api<Label>('/api/labels', { method: 'POST', body: JSON.stringify({ name }) })
  commit({ labels: [...state.labels, label].sort((a, b) => a.name.localeCompare(b.name)) })
  return label
}
