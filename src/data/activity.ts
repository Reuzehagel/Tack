import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'
import { useLiveIssue } from './live'
import { preloadPullRequests } from './pull-requests'
import type { EventKind } from '../../worker/events'
import type { Priority, Relation, Status } from './issues'
import type { QuestionState } from './questions'

// One person's emoji on a comment. A comment's reactions come oldest first.
export type Reaction = { emoji: string; userId: string }

type PullRequestRef = { repo: string; number: number; title: string; url: string }

// What each kind of event carries. The kinds come from the Worker: one it records that this doesn't describe
// fails to compile here.
type EveryKind<T extends Record<EventKind, object>> = T
type EventFields = EveryKind<{
  created: object
  // question: what it asks, when the comment is a question (TCK-28), else null.
  comment: {
    body: string
    editedAt: string | null
    reactions: Reaction[]
    parentId: number | null
    mentions: string[]
    question: QuestionState | null
  }
  status: { from: Status; to: Status }
  priority: { from: Priority; to: Priority }
  assignee: { from: string | null; to: string | null }
  labels: { from: string[]; to: string[] }
  // Issue numbers; null is no parent.
  parent: { from: number | null; to: number | null }
  // The relation before and after, read from this issue; null when there was none, or is none now.
  relation: { from: Relation | null; to: Relation | null }
  // Days written YYYY-MM-DD; null is no due date.
  'due-date': { from: string | null; to: string | null }
  // The due date the issue reached. Recorded with no user, when its assignee's Inbox loads on or after that day.
  due: { to: string }
  // Project ids: the issue moved from one project to another.
  project: { from: number; to: number }
  // A merged pull request that mentions the issue moved it to Done from the status in `from`. Recorded with no user.
  'pr-merged': { from: Status; to: PullRequestRef }
  // A pull request mentions the issue now (its title, description or branch name), or was closed without merging.
  // fixes: it moves the issue (title, branch or a closing word); absent on events from before links said so.
  'pr-linked': { to: PullRequestRef & { fixes?: boolean } }
  'pr-closed': { to: PullRequestRef }
  // A pull request moved the issue forward: a draft to In Progress, one ready for review to In Review.
  'pr-moved': { from: Status; to: PullRequestRef & { status: Status } }
  // An approval or a change request on a pull request that mentions the issue, by the reviewer's GitHub name.
  'pr-review': { to: PullRequestRef & { state: 'approved' | 'changes_requested'; reviewer: string } }
  // A pull request's checks on its head commit (sha) became failing, or passing once all finished.
  'pr-checks': { to: PullRequestRef & { checks: 'failing' | 'passing'; sha: string } }
}>

// One entry in an issue's activity, as GET /api/issues/:number/activity returns it. userId is null on 'due' and
// pull request events, and on events from before anyone was recorded.
export type IssueEvent = { [K in EventKind]: { id: number; userId: string | null; createdAt: string; kind: K } & EventFields[K] }[EventKind]

// The store: each issue's activity once it has been shown, oldest first.
const feeds = new Map<number, IssueEvent[]>()
const listeners = new Set<() => void>()

const set = (number: number, events: IssueEvent[]) => {
  feeds.set(number, events)
  listeners.forEach((listener) => listener())
}

async function load(number: number) {
  try {
    set(number, await api<IssueEvent[]>(`/api/issues/${number}/activity`))
  } catch (error) {
    toast('Couldn’t load the activity', { description: (error as Error).message })
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Loads again whenever `version` changes: pass the issue's updatedAt, so a saved change shows up in the feed. A comment
// leaves updatedAt alone, so the server's push loads it too.
// undefined until the first load finishes.
export function useActivity(number: number, version: string) {
  useEffect(() => {
    load(number)
  }, [number, version])
  useLiveIssue(number, load)
  return useSyncExternalStore(subscribe, () => feeds.get(number))
}

// Resolves to whether the server saved it.
// parentId: the comment this one replies to.
export async function addComment(number: number, body: string, parentId: number | null = null) {
  try {
    const comment = await api<IssueEvent>(`/api/issues/${number}/comments`, { method: 'POST', body: JSON.stringify({ body, parentId }) })
    set(number, [...(feeds.get(number) ?? []), comment])
    return true
  } catch (error) {
    toast('Couldn’t post the comment', { description: (error as Error).message })
    return false
  }
}

// Resolves to whether the server saved it.
export async function editComment(number: number, id: number, body: string) {
  try {
    const saved = await api<IssueEvent>(`/api/issues/${number}/comments/${id}`, { method: 'PATCH', body: JSON.stringify({ body }) })
    set(
      number,
      (feeds.get(number) ?? []).map((event) => (event.id === id ? saved : event)),
    )
    return true
  } catch (error) {
    toast('Couldn’t save the comment', { description: (error as Error).message })
    return false
  }
}

// Adds your reaction, or takes it back if it's there: at once, then as the server has it. If the server refuses,
// says so and reloads the feed.
export async function toggleReaction(number: number, id: number, emoji: string, userId: string) {
  const withReactions = (change: (reactions: Reaction[]) => Reaction[]) =>
    set(
      number,
      (feeds.get(number) ?? []).map((event) =>
        event.id === id && event.kind === 'comment' ? { ...event, reactions: change(event.reactions) } : event,
      ),
    )
  withReactions((reactions) => {
    const mine = (reaction: Reaction) => reaction.emoji === emoji && reaction.userId === userId
    return reactions.some(mine) ? reactions.filter((reaction) => !mine(reaction)) : [...reactions, { emoji, userId }]
  })
  try {
    const saved = await api<Reaction[]>(`/api/issues/${number}/comments/${id}/reactions`, { method: 'POST', body: JSON.stringify({ emoji }) })
    withReactions(() => saved)
  } catch (error) {
    toast('Couldn’t react', { description: (error as Error).message })
    await load(number)
  }
}

// Removes it and its replies at once; if the server refuses, says so and reloads the feed.
export async function deleteComment(number: number, id: number) {
  set(
    number,
    (feeds.get(number) ?? []).filter((event) => event.id !== id && !(event.kind === 'comment' && event.parentId === id)),
  )
  try {
    await api<null>(`/api/issues/${number}/comments/${id}`, { method: 'DELETE' })
  } catch (error) {
    toast('Couldn’t delete the comment', { description: (error as Error).message })
    await load(number)
  }
}

// Loads what an issue's page fetches and hasn't yet, its feed and pull requests, when a link to it is pointed at, so
// the page opens with them.
export function preloadIssue(number: number) {
  if (!feeds.has(number)) load(number)
  preloadPullRequests(number)
}

// Loads an issue's feed again, as after an answer that added a reply and changed its question.
export const reloadActivity = (number: number) => load(number)
