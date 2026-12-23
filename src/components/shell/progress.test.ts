import { expect, test } from 'vitest'
import type { Status } from '@/data/issues'
import { projectProgress } from './progress'

const issues = (counts: Partial<Record<Status, number>>) =>
  Object.entries(counts).flatMap(([status, count]) => Array.from({ length: count }, () => ({ status: status as Status })))

test('only done issues count as done', () => {
  expect(projectProgress(issues({ done: 1, 'in-review': 1, 'in-progress': 1, todo: 1, backlog: 1 }))).toEqual({ done: 1, total: 5, percent: 20 })
})

test('canceled issues count in neither the done nor the total', () => {
  expect(projectProgress(issues({ done: 1, todo: 1, canceled: 8 }))).toEqual({ done: 1, total: 2, percent: 50 })
})

test('a project with no issues, or only canceled ones, has no progress', () => {
  expect(projectProgress([])).toBeNull()
  expect(projectProgress(issues({ canceled: 2 }))).toBeNull()
})

test('rounding never says 0% with something done, or 100% with something left', () => {
  expect(projectProgress(issues({ done: 1, todo: 299 }))?.percent).toBe(1)
  expect(projectProgress(issues({ done: 299, todo: 1 }))?.percent).toBe(99)
  expect(projectProgress(issues({ todo: 3 }))?.percent).toBe(0)
  expect(projectProgress(issues({ done: 3 }))?.percent).toBe(100)
})
