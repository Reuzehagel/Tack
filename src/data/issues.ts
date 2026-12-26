import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { labelColors, priorities, statuses } from '../../worker/issue-input'
import { type Part, type SentPart, heldParts, mergeParts, partsHeader } from '../../worker/issue-parts'
import type { RelationType } from '../../worker/relations'
import type { Saved } from '@/design-system/text-sync'
import { TextChanged, api, startedFrom } from './api'
import { inPlainWords } from './plain-words'
import { canSave, saveParts, savedParts } from './saved-issues'
import { createListeners, polling, whileShown } from './store'
import { followFilterLabels } from './view'

// The Worker's lists are the source; worker/schema.test.ts checks them against the database's CHECKs.
export type Status = (typeof statuses)[number]
export type Priority = (typeof priorities)[number]
// `agent`: a user with an MCP token instead of a password.
export type Person = { id: string; name: string; avatarUrl: string | null; agent: boolean }
export type LabelColor = (typeof labelColors)[number]
export type Label = { name: string; color: LabelColor }
// How another issue relates to this one, read from this one.
export type { RelationType }
export type Relation = { type: RelationType; number: number }
// An archived project leaves the sidebar, All issues, the Project picker and the new-issue choices; its issues stay in it. formerKeys still open its page.
export type Project = { id: number; name: string; key: string; archived: boolean; formerKeys: string[] }

export type Issue = {
  number: number
  title: string
  description: string
  status: Status
  priority: Priority
  assigneeId: string | null
  parentNumber: number | null
  projectId: number
  // Its project's key and its number in that project (WEB-3), from the server; number is the id the API uses.
  key: string
  // Keys it had in projects it moved out of, which still lead to it.
  formerKeys: string[]
  labels: string[]
  // Ids of the documents linked to it.
  documents: number[]
  relations: Relation[]
  // A day written YYYY-MM-DD, with no time or time zone, or null for none.
  dueDate: string | null
  // Its place in Manual ordering, lower first: issues.sort_order.
  sortOrder: number
  createdAt: string
  updatedAt: string
  // When it was moved to done or canceled (issues.completed_at), null while open.
  completedAt: string | null
  // When its agent was last heard from (TCK-147), only while it's in progress and assigned to an agent.
  heardAt?: string | null
}

export type IssueFields = Pick<Issue, 'title' | 'description' | 'status' | 'priority' | 'assigneeId' | 'parentNumber' | 'projectId' | 'dueDate'>

export const statusOrder: Status[] = ['in-review', 'in-progress', 'todo', 'backlog', 'done', 'canceled']

// Done or canceled: what the list hides unless it shows completed issues, and what a sub-issue count counts as finished.
export const isCompleted = (issue: Pick<Issue, 'status'>) => issue.status === 'done' || issue.status === 'canceled'

// The issue and every issue below it, its sub-issues' sub-issues included: none of them can be its parent.
export function withSubIssues(issues: Issue[], number: number) {
  const below = new Set([number])
  for (let grew = true; grew;) {
    grew = false
    for (const issue of issues) {
      if (issue.parentNumber !== null && below.has(issue.parentNumber) && !below.has(issue.number)) {
        below.add(issue.number)
        grew = true
      }
    }
  }
  return below
}

// The store: a copy of the server's issues, loaded on first use and changed optimistically.
// opened: what openIssue() got ahead of the list, empty once that's here.
type State = { status: 'loading' | 'ready' | 'error'; issues: Issue[]; labels: Label[]; people: Person[]; projects: Project[]; opened: Opened[] }

// What a list of an issue's relatives shows of each.
export type NearIssue = Pick<Issue, 'number' | 'key' | 'title' | 'status' | 'parentNumber'>
// An issue asked for by its key, null when none has it, with its parent, sub-issues and related issues.
type Opened = { key: string; issue: Issue | null; near: NearIssue[] }

let state: State = { status: 'loading', issues: [], labels: [], people: [], projects: [], opened: [] }
let loading: Promise<void> | undefined
// Changes the server has answered so far, so a load can tell whether one landed while it was on its way.
let saves = 0
// Changes sent and not yet answered. A copy read meanwhile may predate them and would undo them on screen, so the load
// waits for the last one's answer (idle), then reads again.
let pending = 0
let idle: (() => void) | undefined
const listeners = createListeners()

const commit = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.notify()
}

// Every change the store sends goes through here.
async function send<T>(path: string, init: Parameters<typeof api>[1]) {
  pending++
  try {
    return await api<T>(path, init).catch(inPlainWords)
  } finally {
    pending--
    saves++
    if (pending === 0) idle?.()
  }
}

// The parts of the issue list as the server last sent them (worker/issue-parts.ts), which a load sends back the versions
// of. An issue changed here is a new object in the store, so the next load still puts the server's copy back.
let held: Part<Issue>[] = []
// Whether the parts this browser kept from the last visit have been read, once a page.
let restored = !canSave
let restoring: Promise<void> | undefined
const restore = () =>
  (restoring ??= savedParts<Issue>().then((parts) => {
    held = parts
    restored = true
  }))
type Answer = { parts?: SentPart<Issue>[]; issues?: Issue[]; labels: Label[]; users: Person[]; projects: Project[] }

const sameItems = (a: Issue[], b: Issue[]) => a.length === b.length && a.every((issue, index) => issue === b[index])
const sameLists = (a: State, b: State) => JSON.stringify([a.labels, a.people, a.projects]) === JSON.stringify([b.labels, b.people, b.projects])

// On a first visit the whole list can take many seconds, so an issue's page asks for its own issue first. With the list
// from the last visit kept, the load downloads next to nothing and this asks for nothing.
let opening: Promise<void> | undefined
const asked = new Set<string>()
export function openIssue(key: string) {
  if (state.status === 'ready' || asked.has(key) || findOpened(key)) return
  asked.add(key)
  opening = (async () => {
    if (!restored) await restore()
    if (held.length > 0) return
    const { users: people, labels, projects, ...found } = await api<Answer & Omit<Opened, 'key'>>(`/api/issues/by-key/${key.toLowerCase()}`)
    if (state.status !== 'ready') commit({ labels, people, projects, opened: [...state.opened, { key, ...found }] })
  })()
    // The list has it too, and says so when that fails as well.
    .catch(() => undefined)
    .finally(() => {
      asked.delete(key)
      commit({})
    })
}

function load() {
  loading ??= (async () => {
    if (!restored) await restore()
    // The list is the bigger answer by far, so on a slow connection it would hold up the issue on screen.
    if (opening) await opening
    for (let seen = -1; seen !== saves;) {
      seen = saves
      const { parts, issues: sent, labels, users, projects } = await api<Answer>('/api/issues', { headers: { [partsHeader]: heldParts(held) } })
      // Kept also when it can't show: the next read then downloads only what changed since.
      const before = held
      held = parts ? mergeParts(held, parts) : []
      saveParts(before, held)
      // A save answered meanwhile moved saves, so the loop reads again.
      if (seen === saves && pending > 0) await new Promise<void>((resolve) => (idle = resolve))
      else if (seen === saves) {
        const issues = sent ?? held.flatMap((part) => part.issues)
        const next = {
          status: 'ready' as const,
          issues: sameItems(state.issues, issues) ? state.issues : issues,
          labels,
          people: users,
          projects,
          opened: [],
        }
        // Most loads find nothing new, and then nothing redraws.
        if (state.status === 'ready' && next.issues === state.issues && sameLists(state, next)) continue
        followLabels(issues, labels)
        commit(next)
      }
    }
  })()
    .catch((error: Error) => {
      commit({ status: 'error' })
      // One toast however often it fails: the id updates the one still showing.
      toast('Couldn’t load issues', { id: 'load-issues', description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

// After a change made elsewhere, like a person renamed: a load already on its way may predate it, so it reads again.
function reload() {
  saves++
  return load()
}

// The server's push reloads the issues through reload() (useLiveIssues in ./live), so the timer is its fallback.
const subscribe = whileShown(listeners, polling(load, { everyMs: 15_000, onlyVisible: true }))

const useStore = () => useSyncExternalStore(subscribe, () => state)

export const useIssues = () => useStore().issues
export const useIssuesStatus = () => useStore().status
// Whether the list has loaded at all: it stays through a failed refresh. Until then, no count of issues means anything.
// People always hold at least you.
export function useIssuesHere() {
  const { status, people, opened } = useStore()
  return status === 'ready' || (status === 'error' && people.length > 0 && opened.length === 0)
}
export const useLabels = () => useStore().labels
// Everyone with an account, for assignees. Comes with the issues.
export const usePeople = () => useStore().people
export const useProjects = () => useStore().projects

const hasKey = (key: string) => (one: { key: string; formerKeys: string[] }) => one.key === key || one.formerKeys.includes(key)
const findOpened = (key: string, opened = state.opened) => opened.find(({ issue }) => issue && hasKey(key)(issue))
export function useIssueByKey(key: string) {
  const { issues, opened } = useStore()
  return issues.find(hasKey(key)) ?? findOpened(key, opened)?.issue ?? undefined
}
// Whether an issue useIssueByKey doesn't find may still turn up.
export function useIssueComing(key: string) {
  const { status, opened } = useStore()
  return (status === 'loading' || asked.has(key)) && !opened.some((one) => one.key === key && !one.issue)
}
// Every issue, or while the list is on its way, the ones near an issue openIssue() got.
export function useIssuesNear(number: number): NearIssue[] {
  const { issues, opened } = useStore()
  const near = opened.find(({ issue }) => issue?.number === number)?.near
  return near ? [...near.filter((one) => !issues.some((issue) => issue.number === one.number)), ...issues] : issues
}
export const useProjectByKey = (key: string) => useProjects().find(hasKey(key))

export function usePersonName() {
  const people = usePeople()
  return (id: string | null) => people.find((person) => person.id === id)?.name ?? 'Someone'
}

// An issue's key by its number, for a parent or a relation: "…" until the store holds it, or its number when it never will.
export const issueKey = (number: number) =>
  (
    state.issues.find((issue) => issue.number === number) ??
    state.opened.flatMap(({ issue, near }) => [...(issue ? [issue] : []), ...near]).find((issue) => issue.number === number)
  )?.key ?? (state.status === 'ready' ? `#${number}` : '…')

// Changes an issue wherever the store holds it.
function replace(number: number, to: (issue: Issue) => Issue) {
  const next = (issue: Issue) => (issue.number === number ? to(issue) : issue)
  commit({
    issues: state.issues.map(next),
    opened: state.opened.map((one) => ({
      ...one,
      issue: one.issue && next(one.issue),
      near: one.near.map((near) => (near.number === number ? { ...near, ...to(near as Issue) } : near)),
    })),
  })
}

// Shows the server's copy of an issue openIssue() got, unless a newer change to it is waiting.
const reopen = (number: number) =>
  api<Issue>(`/api/issues/${number}`)
    .then((issue) => queues.get(number)?.waiting === 1 && replace(number, () => issue))
    .catch(() => undefined)

// Created on the server first, since the issue number comes from there.
export async function createIssue(input: IssueFields) {
  const issue = await send<Issue>('/api/issues', { method: 'POST', body: JSON.stringify(input) })
  commit({ issues: [...state.issues, issue] })
  return issue
}

// One issue's changes go to the server one at a time, in order, so quick toggles can't land out of order.
const queues = new Map<number, { tail: Promise<unknown>; waiting: number }>()

type IssuePatch = Partial<IssueFields & Pick<Issue, 'labels' | 'documents' | 'sortOrder'>>

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
// Resolves to whether the server saved it.
export const updateIssue = async (number: number, patch: IssuePatch) => (await change(number, patch)) === true

// Saves a title or description someone wrote starting from `base`. When it was changed meanwhile, it stays as that made
// it and this resolves to it, for the editor to merge with or ask about.
export const saveIssueText = (number: number, field: 'title' | 'description', text: string, base: string) =>
  change(number, { [field]: text }, { field, base })

function change(number: number, patch: IssuePatch, from?: { field: 'title' | 'description'; base: string }): Promise<Saved> {
  replace(number, (issue) => ({ ...issue, ...patch }))
  // Taken now, from an issue the store holds: a key changes only with the server's answer.
  const key = issueKey(number)
  const queue = queues.get(number) ?? { tail: Promise.resolve(), waiting: 0 }
  queue.waiting++
  const run = queue.tail.then(async (): Promise<Saved> => {
    try {
      const saved = await send<Issue>(`/api/issues/${number}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        headers: from && startedFrom(from.field, from.base),
      })
      // An older answer would undo changes still on their way, so only the last one in line is shown.
      if (queue.waiting === 1) replace(number, () => saved)
      return true
    } catch (error) {
      if (from && error instanceof TextChanged) {
        const { current } = error
        if (queue.waiting === 1) replace(number, (issue) => ({ ...issue, [from.field]: current }))
        void load()
        return { current }
      }
      toast(`Couldn’t update ${key}`, { description: (error as Error).message })
      // The list can be a long way off on a first visit, and this issue's next change waits for this one.
      if (state.opened.some(({ issue }) => issue?.number === number)) await reopen(number)
      else await load()
      return false
    } finally {
      queue.waiting--
    }
  })
  queue.tail = run
  queues.set(number, queue)
  return run
}

const inverse: Record<RelationType, RelationType> = {
  blocks: 'blocked-by',
  'blocked-by': 'blocks',
  related: 'related',
  'duplicate-of': 'duplicated-by',
  'duplicated-by': 'duplicate-of',
}

// Sets how issue `number` relates to issue `other` (null takes the relation away), on both at once. If the server
// refuses, says so and reloads the server's copy.
export async function setRelation(number: number, other: number, type: RelationType | null) {
  const relate = (issue: Issue, to: number, value: RelationType | null) => ({
    ...issue,
    relations: [...issue.relations.filter((relation) => relation.number !== to), ...(value ? [{ type: value, number: to }] : [])],
  })
  commit({
    issues: state.issues.map((issue) =>
      issue.number === number ? relate(issue, other, type) : issue.number === other ? relate(issue, number, type && inverse[type]) : issue,
    ),
  })
  try {
    const path = `/api/issues/${number}/relations/${other}`
    const saved = await send<Issue[]>(path, type ? { method: 'PUT', body: JSON.stringify({ type }) } : { method: 'DELETE' })
    commit({ issues: state.issues.map((issue) => saved.find((one) => one.number === issue.number) ?? issue) })
  } catch (error) {
    toast(`Couldn’t change how ${issueKey(number)} relates to ${issueKey(other)}`, { description: (error as Error).message })
    await load()
  }
}

// Created on the server first, which also picks its color. Throws the server's message, like a name already taken.
export async function createLabel(name: string, color?: LabelColor) {
  const label = await send<Label>('/api/labels', { method: 'POST', body: JSON.stringify({ name, color }) })
  commit({ labels: [...state.labels, label].sort((a, b) => a.name.localeCompare(b.name)) })
  return label
}
// Renames a label or changes its color, saved on the server first. Its issues and the list filter follow the new name.
// Throws the server's message, like a name already taken.
export async function updateLabel(name: string, patch: Partial<Label>) {
  const label = await send<Label>(`/api/labels/${encodeURIComponent(name)}`, { method: 'PATCH', body: JSON.stringify(patch) })
  followLabel(name, label)
  return label
}

export async function deleteLabel(name: string) {
  await send(`/api/labels/${encodeURIComponent(name)}`, { method: 'DELETE' })
  followLabel(name, null)
}

function followLabel(name: string, label: Label | null) {
  const follow = (one: string) => (one !== name ? [one] : label ? [label.name] : [])
  commit({
    labels: state.labels.flatMap((one) => (one.name !== name ? [one] : label ? [label] : [])).sort((a, b) => a.name.localeCompare(b.name)),
    issues: state.issues.map((issue) => (issue.labels.includes(name) ? { ...issue, labels: issue.labels.flatMap(follow) } : issue)),
  })
  followFilterLabels(follow)
}

// Someone else's rename or delete arrives only as a new list of labels: a filter on a label that's gone follows it to
// the new name one of its issues carries now, or drops it. Shown stale, it would match nothing.
function followLabels(issues: Issue[], labels: Label[]) {
  const now = new Map(issues.map((issue) => [issue.number, issue.labels]))
  const known = (list: Label[], name: string) => list.some((label) => label.name === name)
  const added = labels.filter((label) => !known(state.labels, label.name)).map((label) => label.name)
  const follow = (name: string) => {
    if (known(labels, name)) return [name]
    const carriers = state.issues.filter((issue) => issue.labels.includes(name))
    return added.filter((label) => carriers.some((issue) => now.get(issue.number)?.includes(label))).slice(0, 1)
  }
  followFilterLabels(follow)
}

// Created on the server first, which checks the key is free. Throws the server's message, like a key already taken.
export async function createProject(input: Pick<Project, 'name' | 'key'>) {
  const project = await send<Project>('/api/projects', { method: 'POST', body: JSON.stringify(input) })
  commit({ projects: [...state.projects, project] })
  return project
}

// Renames, rekeys, archives or unarchives a project. A new key changes its issues' keys, so they load again.
export async function updateProject(id: number, patch: Partial<Pick<Project, 'name' | 'key' | 'archived'>>) {
  const project = await send<Project>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
  commit({ projects: state.projects.map((one) => (one.id === id ? project : one)) })
  if (patch.key !== undefined) await load()
  return project
}

// Only a project with no issues can be deleted; the server's message says so otherwise.
export async function deleteProject(id: number) {
  await send(`/api/projects/${id}`, { method: 'DELETE' })
  commit({ projects: state.projects.filter((project) => project.id !== id) })
}

// After someone's name or picture changes: the people come with the issues.
export { reload as reloadIssues }
