import { useSyncExternalStore } from 'react'

export type Status = 'backlog' | 'todo' | 'in-progress' | 'done' | 'canceled'
export type Priority = 'none' | 'urgent' | 'high' | 'medium' | 'low'
export type Person = { id: string; name: string }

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

export const statusOrder: Status[] = ['in-progress', 'todo', 'backlog', 'done', 'canceled']

export const people: Person[] = [
  { id: 'ada', name: 'Ada Lovelace' },
  { id: 'grace', name: 'Grace Hopper' },
  { id: 'alan', name: 'Alan Turing' },
]

// shortcut: the signed-in user is fixed until there's auth (Cloudflare Access).
export const me = people[0]

export const issueKey = (issue: Pick<Issue, 'number'>) => `TCK-${issue.number}`

const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()

const seed: Omit<Issue, 'createdAt' | 'updatedAt'>[] = [
  { number: 1, title: 'Set up the design system', description: 'Tokens, primitives, lint rules and the preview page.', status: 'done', priority: 'high', assigneeId: 'ada', labels: ['Design'] },
  { number: 2, title: 'App shell with sidebar and issue list', description: 'Sidebar navigation, grouped issue list and issue detail on mock data.', status: 'in-progress', priority: 'high', assigneeId: 'ada', labels: ['Feature'] },
  { number: 3, title: 'D1 schema and migrations for issues', description: 'Issues and labels tables, created through cf d1 migrations.', status: 'todo', priority: 'high', assigneeId: 'ada', labels: ['Infra'] },
  { number: 4, title: 'Issues API on the Worker', description: 'List, create and update issues under /api.', status: 'todo', priority: 'medium', assigneeId: 'grace', labels: ['Infra'] },
  { number: 5, title: 'Optimistic updates with TanStack Query', description: 'Changes show at once and roll back if the server rejects them.', status: 'backlog', priority: 'medium', assigneeId: null, labels: ['Feature'] },
  { number: 6, title: 'Board view grouped by status', description: 'Columns per status, with drag between them.', status: 'backlog', priority: 'low', assigneeId: null, labels: ['Feature', 'Design'] },
  { number: 7, title: 'J and K to move through the issue list', description: '', status: 'todo', priority: 'medium', assigneeId: 'alan', labels: ['Feature'] },
  { number: 8, title: 'Search issues from the command palette', description: 'Match on title and key, open the issue on Enter.', status: 'backlog', priority: 'medium', assigneeId: null, labels: ['Feature'] },
  { number: 9, title: 'Put the deployed app behind Cloudflare Access', description: 'Only my email gets in.', status: 'backlog', priority: 'urgent', assigneeId: 'ada', labels: ['Infra'] },
  { number: 10, title: 'Input borders are below 3:1 contrast', description: 'The soft hairline look fails WCAG 1.4.11 for control edges.', status: 'todo', priority: 'low', assigneeId: 'grace', labels: ['Bug', 'Design'] },
  { number: 11, title: 'Edit the title and description in place', description: '', status: 'backlog', priority: 'none', assigneeId: null, labels: ['Feature'] },
  { number: 12, title: 'Empty states for filtered lists', description: '', status: 'canceled', priority: 'none', assigneeId: null, labels: ['Design'] },
]

let issues: Issue[] = seed.map((issue, index) => ({
  ...issue,
  createdAt: day(30 - index * 2),
  updatedAt: day(Math.max(0, 12 - index)),
}))
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const commit = (next: Issue[]) => {
  issues = next
  listeners.forEach((listener) => listener())
}

// shortcut: an in-memory store that resets on reload; it becomes the D1 API with TanStack Query.
export const useIssues = () => useSyncExternalStore(subscribe, () => issues)

export const useIssue = (number: number) => useIssues().find((issue) => issue.number === number)

export function createIssue(input: Pick<Issue, 'title' | 'description' | 'status' | 'priority' | 'assigneeId'>) {
  const now = new Date().toISOString()
  const issue: Issue = {
    ...input,
    number: Math.max(0, ...issues.map((i) => i.number)) + 1,
    labels: [],
    createdAt: now,
    updatedAt: now,
  }
  commit([...issues, issue])
  return issue
}

export function updateIssue(number: number, patch: Partial<Omit<Issue, 'number' | 'createdAt'>>) {
  commit(
    issues.map((issue) => (issue.number === number ? { ...issue, ...patch, updatedAt: new Date().toISOString() } : issue)),
  )
}
