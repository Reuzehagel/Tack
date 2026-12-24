import { expect, test } from 'vitest'
import { type Notification, inboxEntries, withIssues, withoutAsked } from './inbox'
import type { Issue } from './issues'

const notification = (id: number, issue: number, readAt: string | null, archivedAt: string | null = null): Notification => ({
  id,
  reason: 'activity',
  readAt,
  archivedAt,
  issue: { number: issue, key: `TCK-${issue}`, title: `Issue ${issue}`, status: 'todo' },
  event: { id, userId: 'grace', createdAt: '2026-12-11T10:00:00.000Z', kind: 'created' },
})

test('one entry per issue, in the order of its newest notification, unread while any notification is', () => {
  const entries = inboxEntries([notification(9, 2, '2026-12-11T11:00:00.000Z'), notification(8, 1, null), notification(7, 2, null)])
  expect(entries.map((entry) => [entry.latest.id, entry.unread])).toEqual([
    [9, true],
    [8, true],
  ])
  expect(inboxEntries([notification(5, 3, '2026-12-11T11:00:00.000Z')])[0]!.unread).toBe(false)
})

test('an entry is archived only while every notification on its issue is', () => {
  const at = '2026-12-11T11:00:00.000Z'
  const entries = inboxEntries([notification(9, 2, null), notification(8, 1, at, at), notification(7, 2, at, at), notification(6, 1, at, at)])
  expect(entries.map((entry) => [entry.latest.issue.number, entry.archived])).toEqual([
    [2, false],
    [1, true],
  ])
})

test("a notification shows its issue's key, title and status as the issue list has them", () => {
  const issues = [{ number: 1, key: 'WEB-4', title: 'Renamed', status: 'done', description: 'Long' }] as Issue[]
  expect(withIssues([notification(9, 1, null), notification(8, 2, null)], issues).map((item) => item.issue)).toEqual([
    { number: 1, key: 'WEB-4', title: 'Renamed', status: 'done' },
    { number: 2, key: 'TCK-2', title: 'Issue 2', status: 'todo' },
  ])
})

const at = (item: Notification, hour: string, kind: 'comment' | 'created'): Notification => ({
  ...item,
  event: {
    ...item.event,
    createdAt: `2026-12-11T${hour}:00:00.000Z`,
    ...(kind === 'comment' ? { kind, body: 'Hi', editedAt: null } : { kind }),
  } as Notification['event'],
})

test('a comment still unread when the issue changed after it stays on the row, also once both are read', () => {
  const change = at(notification(9, 1, null), '10', 'created')
  const comment = at(notification(8, 1, null), '09', 'comment')
  const shown = (...items: Notification[]) => inboxEntries(items)[0]!.latest.id
  expect(shown(change, comment)).toBe(8)
  expect(shown({ ...change, readAt: '2026-12-11T12:00:00.000Z' }, { ...comment, readAt: '2026-12-11T12:00:00.000Z' })).toBe(8)
  // Read before the change came: the change is the news.
  expect(shown(change, { ...comment, readAt: '2026-12-11T09:30:00.000Z' })).toBe(9)
  // The newest comment wins over an older one.
  expect(shown(change, comment, at(notification(7, 1, null), '08', 'comment'))).toBe(8)
})

test('a row sits where the notification it shows belongs', () => {
  const entries = inboxEntries([
    at(notification(9, 1, null), '10', 'created'),
    at(notification(8, 2, null), '09', 'created'),
    at(notification(7, 1, null), '08', 'comment'),
  ])
  expect(entries.map((entry) => entry.latest.id)).toEqual([8, 7])
})

test('an issue with an open question asked of you has no entry of its own', () => {
  const entries = inboxEntries([notification(9, 2, null), notification(8, 1, null)])
  expect(withoutAsked(entries, [{ issueNumber: 2 }]).map((entry) => entry.latest.issue.number)).toEqual([1])
  expect(withoutAsked(entries, undefined)).toHaveLength(2)
})
