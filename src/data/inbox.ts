import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { IssueEvent } from './activity'
import { today } from '@/design-system/day'
import { api } from './api'
import type { Status } from './issues'

// Why you were told: mentioned in a comment, a reply to your comment, the issue assigned to you, or anything else
// on an issue assigned to you.
export type Reason = 'mention' | 'reply' | 'assigned' | 'activity'

// One thing you were told about, as GET /api/inbox returns them: newest first.
export type Notification = {
  id: number
  reason: Reason
  readAt: string | null
  issue: { number: number; key: string; title: string; status: Status }
  event: IssueEvent
}

// One row per issue: its newest notification, unread while any of them is.
export type InboxEntry = { latest: Notification; unread: boolean }

export function inboxEntries(notifications: Notification[]): InboxEntry[] {
  const entries = new Map<number, InboxEntry>()
  for (const item of notifications) {
    const entry = entries.get(item.issue.number)
    if (entry) entry.unread ||= !item.readAt
    else entries.set(item.issue.number, { latest: item, unread: !item.readAt })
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
    toast("Couldn't load your inbox", { description: (error as Error).message })
  }
}

// Nothing pushes new notifications, so while anything shows the inbox it loads again every minute and whenever the
// window comes back into focus.
let timer: number | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    load()
    window.addEventListener('focus', load)
    timer = window.setInterval(load, 60_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    window.removeEventListener('focus', load)
    window.clearInterval(timer)
  }
}

// Your notifications, newest first. undefined until the first load finishes.
export const useInbox = () => useSyncExternalStore(subscribe, () => notifications)

// Marks everything you were told about these issues read or unread: at once, then on the server. If the server
// refuses, says so and loads the inbox again.
export async function markRead(issues: number[], read: boolean) {
  if (!notifications || issues.length === 0) return
  const readAt = read ? new Date().toISOString() : null
  changes++
  set(notifications.map((item) => (issues.includes(item.issue.number) ? { ...item, readAt: read ? (item.readAt ?? readAt) : null } : item)))
  try {
    await api<null>('/api/inbox', { method: 'PATCH', body: JSON.stringify({ issues, read }) })
    changes++
  } catch (error) {
    changes++
    toast(read ? "Couldn't mark it read" : "Couldn't mark it unread", { description: (error as Error).message })
    await load()
  }
}
