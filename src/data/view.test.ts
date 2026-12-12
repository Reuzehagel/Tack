import { expect, test, vi } from 'vitest'

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }))
const { load } = await import('./view')

test('a view saved with the "show completed" switch keeps its choice', () => {
  expect(load(JSON.stringify({ showCompleted: false })).completed).toBe('none')
  expect(load(JSON.stringify({ showCompleted: true })).completed).toBe('all')
  expect(load(JSON.stringify({ showCompleted: false }))).not.toHaveProperty('showCompleted')
})

test('a view saved before status and project filters keeps its filters and gains the new ones', () => {
  const view = load(JSON.stringify({ filters: { priority: ['high'], assignee: [], labels: ['Bug'], due: ['overdue'] }, properties: ['id'] }))
  expect(view.filters).toEqual({ status: [], priority: ['high'], assignee: [], labels: ['Bug'], project: [], due: ['overdue'] })
  expect(view.properties).toEqual(['id'])
  expect(view).toMatchObject({ subGrouping: 'none', showSubIssues: true, showEmptyGroups: false })
})

test('a view saved before due dates shows them; nothing saved or unreadable gives the defaults', () => {
  expect(load(JSON.stringify({ filters: { priority: [], assignee: [], labels: [] }, properties: ['id'] })).properties).toEqual(['id', 'due'])
  expect(load(null).completed).toBe('all')
  expect(load('{').layout).toBe('list')
})
