import type { IssueEvent } from '@/data/activity'

// Shared by the activity feed and the Inbox; their components are in describe-event.tsx.

export type Change = Exclude<IssueEvent, { kind: 'comment' }>
export type Name = (id: string | null) => string

export const fullDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

export const labelDiff = (event: Extract<Change, { kind: 'labels' }>) => ({
  added: event.to.filter((label) => !event.from.includes(label)),
  removed: event.from.filter((label) => !event.to.includes(label)),
})
