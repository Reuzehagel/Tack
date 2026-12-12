import { expect, test } from 'vitest'
import { type Notification, inboxEntries } from './inbox'

const notification = (id: number, issue: number, readAt: string | null): Notification => ({
  id,
  reason: 'activity',
  readAt,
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
