import { expect, test } from 'vitest'
import type { Issue } from '@/data/issues'
import { upcoming } from './upcoming'

const issue = (number: number, dueDate: string | null, patch: Partial<Issue> = {}): Issue => ({
  number,
  title: `Issue ${number}`,
  projectId: 1,
  key: `TCK-${number}`,
  formerKeys: [],
  description: '',
  status: 'todo',
  priority: 'none',
  assigneeId: null,
  parentNumber: null,
  dueDate,
  sortOrder: number,
  relations: [],
  labels: [],
  documents: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  completedAt: null,
  ...patch,
})

// December 2026: the 14th is a Monday, the 20th a Sunday. Late in the evening, so a UTC day would show.
const at = (day: number) => new Date(2026, 11, day, 23, 30)
const groups = (issues: Issue[], now: Date) => upcoming(issues, now).map((group) => [group.id, ...group.issues.map((one) => one.number)])

// One issue due each day from the 13th to the 22nd, numbered by its day.
const daily = Array.from({ length: 10 }, (_, index) => issue(13 + index, `2026-12-${13 + index}`))

test('the week runs through Sunday, without overdue issues or next week’s', () => {
  expect(groups(daily, at(14))).toEqual([
    ['today', 14],
    ['tomorrow', 15],
    ['week', 16, 17, 18, 19, 20],
  ])
  expect(groups(daily, at(18))).toEqual([
    ['today', 18],
    ['tomorrow', 19],
    ['week', 20],
  ])
})

test('at the week’s end only today and tomorrow are left, even when tomorrow is next week', () => {
  expect(groups(daily, at(19))).toEqual([
    ['today', 19],
    ['tomorrow', 20],
  ])
  expect(groups(daily, at(20))).toEqual([
    ['today', 20],
    ['tomorrow', 21],
  ])
})

test('a week that crosses the year still ends on Sunday', () => {
  const issues = [issue(1, '2026-12-31'), issue(2, '2027-01-01'), issue(3, '2027-01-03'), issue(4, '2027-01-04')]
  expect(groups(issues, new Date(2026, 11, 30, 9))).toEqual([
    ['tomorrow', 1],
    ['week', 2, 3],
  ])
})

test('finished issues and ones with no due date are left out, and nothing due is no groups', () => {
  const issues = [issue(1, '2026-12-14', { status: 'done' }), issue(2, '2026-12-15', { status: 'canceled' }), issue(3, null)]
  expect(upcoming(issues, at(14))).toEqual([])
})

test('a group lists the soonest first, then by priority', () => {
  const issues = [issue(1, '2026-12-18'), issue(2, '2026-12-16', { priority: 'low' }), issue(3, '2026-12-16', { priority: 'urgent' })]
  expect(groups(issues, at(14))).toEqual([['week', 3, 2, 1]])
})
