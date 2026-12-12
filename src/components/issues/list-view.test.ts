import { expect, test } from 'vitest'
import type { Issue } from '@/data/issues'
import { ordered, visible } from './list-view'

const issue = (number: number, patch: Partial<Issue> = {}): Issue => ({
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
  dueDate: null,
  relations: [],
  labels: [],
  documents: [],
  createdAt: `2026-12-0${number}T00:00:00.000Z`,
  updatedAt: `2026-12-0${number}T00:00:00.000Z`,
  ...patch,
})

const noFilters = { priority: [], assignee: [], labels: [], due: [] }
const numbers = (issues: Issue[]) => issues.map((i) => i.number)

test('hiding completed issues drops done and canceled', () => {
  const issues = [issue(1), issue(2, { status: 'done' }), issue(3, { status: 'canceled' })]
  expect(numbers(visible(issues, { filters: noFilters, showCompleted: false }))).toEqual([1])
  expect(numbers(visible(issues, { filters: noFilters, showCompleted: true }))).toEqual([1, 2, 3])
})

test('filters are OR within a field and AND across fields', () => {
  const issues = [
    issue(1, { priority: 'high', labels: ['Bug'] }),
    issue(2, { priority: 'urgent', labels: ['Feature'] }),
    issue(3, { priority: 'high', labels: ['Feature'] }),
  ]
  const filters = { ...noFilters, priority: ['high' as const, 'urgent' as const], labels: ['Feature'] }
  expect(numbers(visible(issues, { filters, showCompleted: true }))).toEqual([2, 3])
})

test('the unassigned filter matches issues without an assignee', () => {
  const issues = [issue(1, { assigneeId: 'ada' }), issue(2)]
  const filters = { ...noFilters, assignee: ['unassigned'] }
  expect(numbers(visible(issues, { filters, showCompleted: true }))).toEqual([2])
})

test('priority ordering puts urgent first and no priority last, newest first within a priority', () => {
  const issues = [issue(1, { priority: 'none' }), issue(2, { priority: 'low' }), issue(3, { priority: 'urgent' }), issue(4, { priority: 'low' })]
  expect(numbers(ordered(issues, 'priority'))).toEqual([3, 4, 2, 1])
})

test('date orderings put the most recent first', () => {
  const issues = [issue(1), issue(3), issue(2)]
  expect(numbers(ordered(issues, 'created'))).toEqual([3, 2, 1])
  expect(numbers(ordered(issues, 'updated'))).toEqual([3, 2, 1])
})

test('the due filters: overdue is open and due before today, today is due today whatever its status', () => {
  const issues = [
    issue(1, { dueDate: '2026-12-11' }),
    issue(2, { dueDate: '2026-12-11', status: 'done' }),
    issue(3, { dueDate: '2026-12-12' }),
    issue(4, { dueDate: '2026-12-12', status: 'canceled' }),
    issue(5, { dueDate: '2026-12-13' }),
    issue(6),
  ]
  const due = (filter: ('overdue' | 'today')[]) => numbers(visible(issues, { filters: { ...noFilters, due: filter }, showCompleted: true }, '2026-12-12'))
  expect(due(['overdue'])).toEqual([1])
  expect(due(['today'])).toEqual([3, 4])
  expect(due(['overdue', 'today'])).toEqual([1, 3, 4])
})
