import { expect, test, vi } from 'vitest'

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }))
const { load, toggleFilter, toggleExcluded, clearFilter, clearFilters, followFilterLabels, setView, viewOf } = await import('./view')

test('a view saved with the "show completed" switch keeps its choice', () => {
  expect(load(JSON.stringify({ showCompleted: false })).completed).toBe('none')
  expect(load(JSON.stringify({ showCompleted: true })).completed).toBe('all')
})

test('a view saved before status and project filters keeps its filters and gains the new ones', () => {
  const view = load(JSON.stringify({ filters: { priority: ['high'], assignee: [], labels: ['Bug'], due: ['overdue'] }, properties: ['id'] }))
  expect(view.filters).toEqual({ status: [], priority: ['high'], assignee: [], labels: ['Bug'], project: [], due: ['overdue'] })
  expect(view.properties).toEqual(['id'])
  expect(view).toMatchObject({ subGrouping: 'none', showSubIssues: true, showEmptyGroups: false })
})

test('a view saved before due dates shows them; nothing saved or unreadable gives the defaults', () => {
  expect(load(JSON.stringify({ filters: { priority: [], assignee: [], labels: [] }, properties: ['id'] })).properties).toEqual(['id', 'due'])
  expect(load(null).completed).toBe('week')
  expect(load(JSON.stringify({ completed: 'all' })).completed).toBe('all')
  expect(load('{').layout).toBe('list')
  expect(load(JSON.stringify({ layout: 'board' })).layout).toBe('board')
  expect(load(JSON.stringify({ layout: 'calendar' })).layout).toBe('calendar')
})

test('a field\'s first pick is "is", even after it was "is not" and emptied', () => {
  let view = toggleExcluded(toggleFilter(load(null), 'labels', 'Bug'), 'labels')
  expect(view.excluded).toEqual(['labels'])
  expect(toggleFilter(view, 'labels', 'UI').excluded).toEqual(['labels'])
  view = toggleFilter(view, 'labels', 'Bug')
  expect(view.excluded).toEqual([])
  // A label rename or delete empties the list without the menu: the next pick still starts as "is".
  expect(toggleFilter({ ...view, excluded: ['labels'] }, 'labels', 'UI').excluded).toEqual([])
  expect(clearFilter(toggleExcluded(toggleFilter(view, 'due', 'overdue'), 'due'), 'due')).toMatchObject({ excluded: [], filters: { due: [] } })
})

test('a view saved before "is not" filters has none', () => {
  expect(load(JSON.stringify({ filters: { labels: ['Bug'] } })).excluded).toEqual([])
})

test('each page keeps its own filters and shares the rest of the view (TCK-322)', () => {
  setView('my-issues', (view) => ({ ...toggleFilter(view, 'priority', 'urgent'), layout: 'board' }))
  setView('project-1', (view) => toggleExcluded(toggleFilter(view, 'labels', 'Bug'), 'labels'))
  expect(viewOf('issues')).toMatchObject({ layout: 'board', filters: { priority: [], labels: [] }, excluded: [] })
  expect(viewOf('my-issues')).toMatchObject({ layout: 'board', filters: { priority: ['urgent'], labels: [] }, excluded: [] })
  expect(viewOf('project-1')).toMatchObject({ layout: 'board', filters: { priority: [], labels: ['Bug'] }, excluded: ['labels'] })
  expect(viewOf('project-2').filters.labels).toEqual([])
  setView('issues', clearFilters)
  expect(viewOf('my-issues').filters.priority).toEqual(['urgent'])
})

test('a renamed label is followed in every page’s filters', () => {
  setView('issues', (view) => toggleFilter(clearFilters(view), 'labels', 'Bug'))
  setView('project-1', (view) => toggleFilter(clearFilters(view), 'labels', 'Bug'))
  followFilterLabels((name) => (name === 'Bug' ? ['Defect'] : [name]))
  expect(viewOf('issues').filters.labels).toEqual(['Defect'])
  expect(viewOf('project-1').filters.labels).toEqual(['Defect'])
})
