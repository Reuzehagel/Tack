import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { IssueEvent } from './activity'
import { today } from '@/design-system/day'
import { api } from './api'
import { onChange } from './live'
import { createListeners, polling, whileShown } from './store'
import { type Issue, type Status, useIssues } from './issues'

// Why you were told: mentioned in a comment, a reply to your comment, the issue assigned to you, or anything else
// on an issue assigned to you.
export type Reason = 'mention' | 'reply' | 'assigned' | 'activity'

// One thing you were told about, as GET /api/inbox returns them: newest first.
export type Notification = {
  id: number
  reason: Reason
  readAt: string | null
  archivedAt: string | null
  issue: { number: number; key: string; title: string; status: Status }
  event: IssueEvent
}

// One row per issue: the notification it shows, unread while any of them is, archived once all of them are.
export type InboxEntry = { latest: Notification; unread: boolean; archived: boolean }

// A comment that was still unread when the issue's fields changed: the row keeps showing what someone said, not the change.
const buried = (comment: Notification, change: Notification) =>
  comment.event.kind === 'comment' && change.event.kind !== 'comment' && (!comment.readAt || comment.readAt > change.event.createdAt)

// Newest first by the notification each shows, which is its newest but for a buried comment.
export function inboxEntries(notifications: Notification[]): InboxEntry[] {
  const entries = new Map<number, InboxEntry>()
  for (const item of notifications) {
    const entry = entries.get(item.issue.number)
    if (entry) {
      entry.unread ||= !item.readAt
      entry.archived &&= !!item.archivedAt
      if (buried(item, entry.latest)) entry.latest = item
    } else entries.set(item.issue.number, { latest: item, unread: !item.readAt, archived: !!item.archivedAt })
  }
  return [...entries.values()].sort((a, b) => b.latest.id - a.latest.id)
}

// The entries whose issue has no open question asked of you, which stands for its issue until you answer it.
export const withoutAsked = (entries: InboxEntry[], questions: { issueNumber: number }[] | undefined) =>
  entries.filter((entry) => !questions?.some((question) => question.issueNumber === entry.latest.issue.number))

// Where an entry opens its issue: at the comment it shows.
export const messageHash = ({ latest: { event } }: InboxEntry) => (event.kind === 'comment' ? `comment-${event.id}` : undefined)

// The issues as the list has them now: a notification's own copy of its issue is as old as the last load, and the push
// skips the tab that renamed or moved it.
export function withIssues(notifications: Notification[], issues: Issue[]): Notification[] {
  const current = new Map(issues.map((issue) => [issue.number, issue]))
  return notifications.map((item) => {
    const issue = current.get(item.issue.number)
    return issue ? { ...item, issue: { number: issue.number, key: issue.key, title: issue.title, status: issue.status } } : item
  })
}

let notifications: Notification[] | undefined
let failed = false
const listeners = createListeners()

const set = (next: Notification[]) => {
  notifications = next
  failed = false
  listeners.notify()
}

// Counts local changes as they start and as the server confirms them. A load that saw either happen may hold the
// state from before, so it's dropped: a focus reload while marking an issue read would otherwise undo it on screen.
let changes = 0

async function load() {
  const seen = changes
  try {
    // The browser's own day, so an issue assigned to you that's due today shows up as due on your calendar.
    const loaded = await api<Notification[]>(`/api/inbox?today=${today()}`)
    if (seen === changes) set(loaded)
  } catch (error) {
    toast('Couldn’t load your inbox', { id: 'load-inbox', description: (error as Error).message })
    failed = true
    listeners.notify()
  }
}

// While anything shows the inbox it loads again on the server's push for any issue (any event may tell you), and, in
// case the push is down, every minute and whenever the window comes back into focus.
const subscribe = whileShown(listeners, polling(load, { everyMs: 60_000, onlyVisible: false }), () =>
  onChange((topics) => topics.some((topic) => topic !== 'documents') && load()),
)

// Loads it again now, while anything shows it: after a change the server makes to it, like answering a question.
export const reloadInbox = async () => {
  if (listeners.any()) await load()
}

// Your notifications, newest first. undefined until the first load finishes.
export function useInbox() {
  const loaded = useSyncExternalStore(subscribe, () => notifications)
  const issues = useIssues()
  return useMemo(() => loaded && withIssues(loaded, issues), [loaded, issues])
}

// Whether loading failed with nothing loaded before to show instead.
export const useInboxFailed = () => useSyncExternalStore(subscribe, () => failed && !notifications)

// Marks an issue read as its page opens, and again when something new arrives while it's open; marked unread by hand,
// it stays unread.
export function useReadWhileOpen(issue: number | undefined) {
  const about = useInbox()?.filter((item) => item.issue.number === issue)
  const newest = about?.[0]?.id
  const unread = about?.some((item) => !item.readAt)
  const seen = useRef<number>(undefined)
  useEffect(() => {
    if (issue === undefined || newest === undefined || seen.current === newest) return
    seen.current = newest
    if (unread) markRead([issue], true)
  }, [issue, newest, unread])
}

// Changes the notifications on these issues at once, then on the server. If the server refuses, says so and loads
// the inbox again. Resolves to whether the server saved it.
async function change(issues: number[], update: (item: Notification) => Notification, request: () => Promise<unknown>, failed: string) {
  if (!notifications || issues.length === 0) return false
  changes++
  set(notifications.map((item) => (issues.includes(item.issue.number) ? update(item) : item)))
  try {
    await request()
    changes++
    return true
  } catch (error) {
    changes++
    toast(failed, { description: (error as Error).message })
    await load()
    return false
  }
}

// Marks everything you were told about these issues read or unread.
export function markRead(issues: number[], read: boolean) {
  const now = new Date().toISOString()
  return change(
    issues,
    (item) => ({ ...item, readAt: read ? (item.readAt ?? now) : null }),
    () => api<null>('/api/inbox', { method: 'PATCH', body: JSON.stringify({ issues, read }) }),
    read ? 'Couldn’t mark it read' : 'Couldn’t mark it unread',
  )
}

// Archives issues in your inbox, marking them read, or brings them back, still read. Anything new on one brings it back too.
export function archive(issues: number[], archived: boolean) {
  const now = new Date().toISOString()
  return change(
    issues,
    (item) => (archived ? { ...item, archivedAt: item.archivedAt ?? now, readAt: item.readAt ?? now } : { ...item, archivedAt: null }),
    // shortcut: one request per issue, as the MCP's mark_inbox does; a bulk route if inboxes grow to hundreds.
    () => Promise.all(issues.map((issue) => api<null>(`/api/inbox/archived/${issue}`, { method: archived ? 'PUT' : 'DELETE' }))),
    archived ? 'Couldn’t archive it' : 'Couldn’t move it back to the inbox',
  )
}

// Archives every one of these at once, and returns what undoes it: the unread ones come back unread.
export function archiveAll(entries: InboxEntry[]) {
  const issues = entries.map((entry) => entry.latest.issue.number)
  const unread = entries.filter((entry) => entry.unread).map((entry) => entry.latest.issue.number)
  const archived = archive(issues, true)
  // After the archiving is saved, so it can't land on top of the undo.
  return async () => {
    await archived
    await Promise.all([archive(issues, false), markRead(unread, false)])
  }
}
