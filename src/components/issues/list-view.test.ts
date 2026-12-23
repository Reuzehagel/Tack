import { expect, test } from 'vitest'
import type { Issue } from '@/data/issues'
import type { FilterField, ViewOptions } from '@/data/view'
import { countBy, groupedProjects, nest, ordered, visible } from './list-view'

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
  sortOrder: number,
  relations: [],
  labels: [],
  documents: [],
  createdAt: `2026-12-0${number}T00:00:00.000Z`,
  updatedAt: `2026-12-0${number}T00:00:00.000Z`,
  completedAt: null,
  ...patch,
})

const noFilters = { status: [], priority: [], assignee: [], labels: [], project: [], due: [] }
const all = { filters: noFilters, excluded: [], completed: 'all' as const, showSubIssues: true }
const numbers = (issues: Issue[]) => issues.map((i) => i.number)

test('grouping by project leaves out an archived project only while it shows none of the issues', () => {
  const project = (id: number, archived: boolean) => ({ id, name: `P${id}`, key: `P${id}`, archived, formerKeys: [] })
  const projects = [project(1, false), project(2, true), project(3, true)]
  expect(groupedProjects(projects, [issue(1, { projectId: 2 })]).map((one) => one.id)).toEqual([1, 2])
})

test('hiding completed issues drops done and canceled', () => {
  const issues = [issue(1), issue(2, { status: 'done' }), issue(3, { status: 'canceled' })]
  expect(numbers(visible(issues, { ...all, completed: 'none' }))).toEqual([1])
  expect(numbers(visible(issues, all))).toEqual([1, 2, 3])
})

test('filters are OR within a field and AND across fields', () => {
  const issues = [
    issue(1, { priority: 'high', labels: ['Bug'] }),
    issue(2, { priority: 'urgent', labels: ['Feature'] }),
    issue(3, { priority: 'high', labels: ['Feature'] }),
  ]
  const filters = { ...noFilters, priority: ['high' as const, 'urgent' as const], labels: ['Feature'] }
  expect(numbers(visible(issues, { ...all, filters }))).toEqual([2, 3])
})

test('the unassigned filter matches issues without an assignee', () => {
  const issues = [issue(1, { assigneeId: 'ada' }), issue(2)]
  const filters = { ...noFilters, assignee: ['unassigned'] }
  expect(numbers(visible(issues, { ...all, filters }))).toEqual([2])
})

test('priority ordering puts urgent first and no priority last, newest first within a priority', () => {
  const issues = [issue(1, { priority: 'none' }), issue(2, { priority: 'low' }), issue(3, { priority: 'urgent' }), issue(4, { priority: 'low' })]
  expect(numbers(ordered(issues, 'priority'))).toEqual([3, 4, 2, 1])
})

test('manual ordering puts the lowest place first, the newest first on a tie', () => {
  const issues = [issue(1, { sortOrder: 2 }), issue(2, { sortOrder: -1.5 }), issue(3, { sortOrder: 2 })]
  expect(numbers(ordered(issues, 'manual'))).toEqual([2, 3, 1])
})

test('due date ordering puts the soonest first and no due date last, by priority on the same day', () => {
  const issues = [
    issue(1),
    issue(2, { dueDate: '2026-12-20' }),
    issue(3, { dueDate: '2026-12-14', priority: 'low' }),
    issue(4, { dueDate: '2026-12-14', priority: 'urgent' }),
    issue(5, { dueDate: '2026-11-30' }),
  ]
  expect(numbers(ordered(issues, 'due'))).toEqual([5, 4, 3, 2, 1])
})

test.each(['priority', 'due'] as const)('%s ordering puts finished issues last, last finished first, one just set done before them', (ordering) => {
  const issues = [
    issue(1, { status: 'done', priority: 'urgent', dueDate: '2026-12-01', completedAt: '2026-12-02T00:00:00.000Z' }),
    issue(2, { status: 'canceled', priority: 'low', dueDate: '2026-12-20', completedAt: '2026-12-10T00:00:00.000Z' }),
    issue(3, { status: 'done' }),
    issue(4),
  ]
  expect(numbers(ordered(issues, ordering))).toEqual([4, 3, 2, 1])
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
  const due = (filter: ('overdue' | 'today')[]) => numbers(visible(issues, { ...all, filters: { ...noFilters, due: filter } }, '2026-12-12'))
  expect(due(['overdue'])).toEqual([1])
  expect(due(['today'])).toEqual([3, 4])
  expect(due(['overdue', 'today'])).toEqual([1, 3, 4])
})

test('completed issues: all, the ones finished in the past week, or none', () => {
  const now = Date.parse('2026-12-12T12:00:00.000Z')
  const issues = [
    // Finished last month and edited yesterday: still not in the past week.
    issue(1, { status: 'done', completedAt: '2026-11-10T00:00:00.000Z', updatedAt: '2026-12-11T00:00:00.000Z' }),
    issue(2, { status: 'canceled', completedAt: '2026-12-10T00:00:00.000Z' }),
    issue(3, { updatedAt: '2026-11-01T00:00:00.000Z' }),
    // Just moved to done, its save not back yet.
    issue(4, { status: 'done' }),
  ]
  const shown = (completed: 'all' | 'week' | 'none') => numbers(visible(issues, { ...all, completed }, '2026-12-12', now))
  expect(shown('all')).toEqual([1, 2, 3, 4])
  expect(shown('week')).toEqual([2, 3, 4])
  expect(shown('none')).toEqual([3])
})

test('hiding sub-issues drops every issue with a parent', () => {
  const issues = [issue(1), issue(2, { parentNumber: 1 })]
  expect(numbers(visible(issues, { ...all, showSubIssues: false }))).toEqual([1])
})

test('status and project filters', () => {
  const issues = [issue(1, { status: 'in-progress' }), issue(2, { projectId: 2 }), issue(3, { status: 'in-progress', projectId: 2 })]
  expect(numbers(visible(issues, { ...all, filters: { ...noFilters, status: ['in-progress'] } }))).toEqual([1, 3])
  expect(numbers(visible(issues, { ...all, filters: { ...noFilters, status: ['in-progress'], project: [2] } }))).toEqual([3])
})

test('"is not" hides the issues holding any of the field\'s values, and passes those holding none', () => {
  const issues = [issue(1, { labels: ['Bug'] }), issue(2, { labels: ['Bug', 'UI'] }), issue(3, { labels: ['UI'] }), issue(4, { assigneeId: 'ada' })]
  const not = (filters: Partial<ViewOptions['filters']>, excluded: FilterField[]) =>
    numbers(visible(issues, { ...all, filters: { ...noFilters, ...filters }, excluded }))
  expect(not({ labels: ['Bug'] }, ['labels'])).toEqual([3, 4])
  expect(not({ labels: ['Bug', 'UI'] }, ['labels'])).toEqual([4])
  expect(not({ assignee: ['unassigned'] }, ['assignee'])).toEqual([4])
  // AND across fields still: is UI and not unassigned, then not Bug and unassigned.
  expect(not({ labels: ['UI'], assignee: ['unassigned'] }, ['assignee'])).toEqual([])
  expect(not({ labels: ['Bug'], assignee: ['unassigned'] }, ['labels'])).toEqual([3])
  // A field marked "is not" with nothing picked filters nothing.
  expect(not({}, ['labels'])).toEqual([1, 2, 3, 4])
})

test('a value counts the issues its filter would show alongside the other fields, ignoring its own', () => {
  const issues = [
    issue(1, { priority: 'high', labels: ['Bug', 'UI'] }),
    issue(2, { priority: 'high', labels: ['Bug'] }),
    issue(3, { priority: 'low', labels: ['UI'] }),
  ]
  const view = { ...all, filters: { ...noFilters, priority: ['high' as const], labels: ['UI'] } }
  expect(countBy(issues, view, 'labels')).toEqual(
    new Map([
      ['Bug', 2],
      ['UI', 1],
    ]),
  )
  expect(countBy(issues, view, 'priority')).toEqual(
    new Map([
      ['high', 1],
      ['low', 1],
    ]),
  )
})

test('subgroups take ids under their group and add to its defaults', () => {
  const by = (field: 'status' | 'priority') => (issues: Issue[]) =>
    [...new Set(issues.map((one) => one[field]))].map((value) => ({
      id: `${field}:${value}`,
      issues: issues.filter((one) => one[field] === value),
      defaults: { [field]: value },
    }))
  const nested = nest(by('status')([issue(1, { priority: 'high' }), issue(2, { status: 'done' }), issue(3, { priority: 'low' })]), by('priority'))
  expect(nested.map((group) => group.subgroups.map((sub) => [sub.id, numbers(sub.issues), sub.defaults]))).toEqual([
    [
      ['status:todo/priority:high', [1], { status: 'todo', priority: 'high' }],
      ['status:todo/priority:low', [3], { status: 'todo', priority: 'low' }],
    ],
    [['status:done/priority:none', [2], { status: 'done', priority: 'none' }]],
  ])
})
