import { expect, test } from 'vitest'
import { type Notification, inboxEntries, withIssues } from './inbox'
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
