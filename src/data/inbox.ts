import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { IssueEvent } from './activity'
import { today } from '@/design-system/day'
import { api } from './api'
import { onChange } from './live'
import type { Status } from './issues'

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

// One row per issue: its newest notification, unread while any of them is, archived once all of them are.
export type InboxEntry = { latest: Notification; unread: boolean; archived: boolean }

export function inboxEntries(notifications: Notification[]): InboxEntry[] {
  const entries = new Map<number, InboxEntry>()
  for (const item of notifications) {
    const entry = entries.get(item.issue.number)
    if (entry) {
      entry.unread ||= !item.readAt
      entry.archived &&= !!item.archivedAt
    } else entries.set(item.issue.number, { latest: item, unread: !item.readAt, archived: !!item.archivedAt })
  }
  return [...entries.values()]
}

let notifications: Notification[] | undefined
const listeners = new Set<() => void>()

const set = (next: Notification[]) => {
  notifications = next
  listeners.forEach((listener) => listener())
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
    toast('Couldn’t load your inbox', { description: (error as Error).message })
  }
}

// While anything shows the inbox it loads again on the server's push for any issue (any event may tell you), and, in
// case the push is down, every minute and whenever the window comes back into focus.
let timer: number | undefined
let stopLive: (() => void) | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    load()
    window.addEventListener('focus', load)
    timer = window.setInterval(load, 60_000)
    stopLive = onChange((topics) => topics.some((topic) => topic !== 'documents') && load())
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    window.removeEventListener('focus', load)
    window.clearInterval(timer)
    stopLive?.()
  }
}

// Loads it again now, while anything shows it: after a change the server makes to it, like answering a question.
export const reloadInbox = async () => {
  if (listeners.size > 0) await load()
}

// Your notifications, newest first. undefined until the first load finishes.
export const useInbox = () => useSyncExternalStore(subscribe, () => notifications)

// Changes the notifications on these issues at once, then on the server. If the server refuses, says so and loads
// the inbox again.
async function change(issues: number[], update: (item: Notification) => Notification, request: () => Promise<unknown>, failed: string) {
  if (!notifications || issues.length === 0) return
  changes++
  set(notifications.map((item) => (issues.includes(item.issue.number) ? update(item) : item)))
  try {
    await request()
    changes++
  } catch (error) {
    changes++
    toast(failed, { description: (error as Error).message })
    await load()
  }
}

// Marks everything you were told about these issues read or unread.
export function markRead(issues: number[], read: boolean) {
  const now = new Date().toISOString()
  return change(
    issues,
    (item) => ({ ...item, readAt: read ? (item.readAt ?? now) : null }),
    () => api<null>('/api/inbox', { method: 'PATCH', body: JSON.stringify({ issues, read }) }),
    read ? "Couldn't mark it read" : "Couldn't mark it unread",
  )
}

// Archives issues in your inbox, marking them read, or brings them back. Anything new on one brings it back too.
export function archive(issues: number[], archived: boolean) {
  const now = new Date().toISOString()
  return change(
    issues,
    (item) => (archived ? { ...item, archivedAt: item.archivedAt ?? now, readAt: item.readAt ?? now } : { ...item, archivedAt: null }),
    // shortcut: one request per issue, as the MCP's mark_inbox does; a bulk route if inboxes grow to hundreds.
    () => Promise.all(issues.map((issue) => api<null>(`/api/inbox/archived/${issue}`, { method: archived ? 'PUT' : 'DELETE' }))),
    archived ? "Couldn't archive it" : "Couldn't move it back to the inbox",
  )
}
