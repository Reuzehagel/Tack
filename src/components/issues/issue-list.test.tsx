// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import Button from '@/design-system/components/button'

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => {},
  Link: ({ params, children }: { params: { key: string }; children: ReactNode }) => <a href={`/issues/${params.key}`}>{children}</a>,
}))
vi.mock('@/data/activity', () => ({ preloadIssue: () => {} }))
vi.mock('@/data/questions', () => ({ useOpenQuestions: () => [], waitingOn: () => [] }))
// Drags are mouse geometry, which jsdom has none of: each row drops onto what `target` names.
const drops = vi.hoisted(() => new Map<number, (over: object) => void>())
vi.mock('./use-pointer-drag', () => ({
  usePointerDrag: () => ({
    drag: null,
    follow: () => {},
    handlers: ({ issue }: { issue: Issue }, onDrop: (over: object) => void) => {
      drops.set(issue.number, onDrop)
      return {}
    },
  }),
}))

const issue = (number: number, fields: Partial<Issue> = {}) => ({
  number,
  key: `TCK-${number}`,
  title: `Issue ${number}`,
  description: '',
  status: 'todo',
  priority: 'none',
  assigneeId: null,
  parentNumber: null,
  projectId: 1,
  formerKeys: [],
  labels: [],
  documents: [],
  relations: [],
  dueDate: null,
  sortOrder: number,
  createdAt: '2026-12-11T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
  completedAt: null,
  ...fields,
})

// The server: what GET /api/issues answers (undefined while it's down), and the numbers it was asked to change.
let server: { issues: ReturnType<typeof issue>[]; labels: { name: string; color: string }[] } | undefined
let changed: number[]

// The first import compiles the whole list, which on a busy computer outlasts a test's 5 seconds.
beforeAll(async () => {
  await import('./issue-list')
}, 60_000)
beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
  vi.resetModules()
  localStorage.clear()
  drops.clear()
  changed = []
  server = { issues: [issue(1), issue(2), issue(3, { status: 'done' })], labels: [] }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      if (!server) return Response.json({ error: 'Down' }, { status: 500 })
      if (path === '/api/issues')
        return Response.json({ ...server, users: [{ id: 'ada', name: 'Ada' }], projects: [{ id: 1, name: 'Tack', key: 'TCK' }] })
      const number = Number(path.split('/').at(-1))
      changed.push(number)
      server.issues = server.issues.map((one) => (one.number === number ? { ...one, ...JSON.parse(String(init.body)) } : one))
      return Response.json(server.issues.find((one) => one.number === number))
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function show(view: object = {}) {
  localStorage.setItem('tack-view', JSON.stringify(view))
  const { default: IssueList } = await import('./issue-list')
  const { FilterBar } = await import('./view-controls')
  const store = await import('@/data/issues')
  function Page() {
    const issues = store.useIssues()
    return (
      <main>
        <h1 tabIndex={-1}>All issues</h1>
        <Button data-filter-button>Filter</Button>
        <FilterBar issues={issues} />
        <IssueList issues={issues} emptyText="No issues yet." />
      </main>
    )
  }
  render(<Page />)
  await waitFor(() => expect(fetch).toHaveBeenCalled())
  await act(async () => {})
  return store
}
const link = (number: number) => screen.queryByRole('link', { name: new RegExp(`Issue ${number}`) })
const filters = (patch: object) => ({ status: [], priority: [], assignee: [], labels: [], project: [], due: [], ...patch })

test('issues stay through a failed refresh; only a failed first load says so in their place', async () => {
  const { reloadIssues } = await show()
  server = undefined
  await act(() => reloadIssues())
  expect(link(1)).toBeTruthy()

  cleanup()
  vi.resetModules()
  await show()
  expect(screen.getByText(/Couldn’t load issues/)).toBeTruthy()
})

test('filters that match nothing are cleared on the spot, and Display options that hide everything are named', async () => {
  await show({ filters: filters({ priority: ['urgent'] }) })
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(link(1)).toBeTruthy()
  expect(document.activeElement?.textContent).toBe('Filter')

  cleanup()
  vi.resetModules()
  server!.issues = [issue(3, { status: 'done' })]
  await show({ completed: 'none' })
  expect(screen.queryByText(/match these filters/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show all issues' }))
  expect(link(3)).toBeTruthy()
})

test.each(['list', 'board', 'calendar'])('the %s says how many older completed issues Past week hides, and shows them', async (layout) => {
  const { today } = await import('@/design-system/day')
  const old = { status: 'done' as const, completedAt: '2020-01-01T00:00:00.000Z' }
  server!.issues = [issue(1, { dueDate: today() }), issue(2, { ...old, dueDate: today() }), issue(3, old)]
  await show({ layout })
  expect(link(2)).toBeNull()
  // The calendar leaves out issues with no due date whatever the setting.
  expect(screen.getByText(/older completed/).textContent).toBe(
    layout === 'calendar' ? '1 older completed issue hidden' : '2 older completed issues hidden',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
  expect(link(2)).toBeTruthy()
  expect(screen.queryByText(/older completed/)).toBeNull()
  expect(document.activeElement?.textContent).toBe('All issues')
})

test('selecting says how many, and clearing the selection returns focus to the row picked last', async () => {
  await show()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select TCK-1' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select TCK-2' }))
  expect(screen.getByRole('status').textContent).toBe('2 selected')
  const clear = screen.getByRole('button', { name: 'Clear selection' })
  clear.focus()
  fireEvent.click(clear)
  expect(screen.getByRole('status').textContent).toBe('')
  expect(document.activeElement).toBe(link(2))
})

test('J, K and the arrows move the focus, Shift with an arrow selects on the way, and Ctrl+A selects all', async () => {
  await show()
  const press = (key: string, held = {}) => fireEvent.keyDown(document.activeElement!, { key, ...held })
  const [first, second] = document.querySelectorAll('main [data-issue] a')
  press('j')
  expect(document.activeElement).toBe(first)
  press('j')
  expect(document.activeElement).toBe(second)
  press('k')
  press('ArrowDown', { shiftKey: true })
  expect(document.activeElement).toBe(second)
  expect(screen.getByRole('status').textContent).toBe('2 selected')
  press('Escape')
  press('a', { ctrlKey: true })
  expect(screen.getByRole('status').textContent).toBe('3 selected')
})

test('drawing a selection doesn’t search it once per issue, which with everything selected freezes a long list', async () => {
  await show()
  const picked = [...document.querySelectorAll<HTMLElement>('main [data-issue]')].map((row) => row.dataset.issue).join()
  const includes = vi.spyOn(Array.prototype, 'includes')
  fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true })
  const searched = includes.mock.contexts.filter((list) => String(list) === picked)
  includes.mockRestore()
  expect(screen.getByRole('status').textContent).toBe('3 selected')
  expect(searched).toEqual([])
})

test.each(['list', 'board'])('focus follows an issue to another group of the %s, and goes to its neighbor when it leaves', async (layout) => {
  const { updateIssue } = await show({ layout, filters: filters({ status: ['todo', 'done'] }) })
  link(1)!.focus()
  const before = link(1)
  await act(() => updateIssue(1, { status: 'done' }))
  expect(link(1)).not.toBe(before)
  expect(document.activeElement).toBe(link(1))

  link(2)!.focus()
  await act(() => updateIssue(2, { status: 'backlog' }))
  expect(link(2)).toBeNull()
  expect(document.activeElement?.textContent).toMatch(/Issue/)
})

test('removing a filter moves focus to the chip beside it, and from the last to the Filter button', async () => {
  await show({ filters: filters({ status: ['todo'], priority: ['none'] }) })
  const remove = (name: string) => screen.getByRole('button', { name: `Remove ${name} filter` })
  remove('Status').focus()
  await act(async () => fireEvent.click(remove('Status')))
  expect(document.activeElement).toBe(remove('Priority'))
  await act(async () => fireEvent.click(remove('Priority')))
  expect(document.activeElement?.textContent).toBe('Filter')
})

test.each([
  ['list', { group: 'status:todo', side: 'end', alt: false }],
  ['board', { column: 'todo', side: 'end' }],
])('a mixed selection dropped on the dragged card’s own group of the %s moves the rest of it', async (layout, over) => {
  await show({ layout })
  if (layout === 'board') {
    // The board has no checkboxes: X selects the card with focus.
    for (const number of [1, 3]) {
      link(number)!.focus()
      fireEvent.keyDown(link(number)!, { key: 'x' })
    }
  } else for (const number of [1, 3]) fireEvent.click(screen.getByRole('checkbox', { name: `Select TCK-${number}` }))
  await act(async () => drops.get(1)!(over))
  expect(changed).toEqual([3])
})

test('a label filter follows a rename made elsewhere and goes with a label deleted elsewhere', async () => {
  server = { issues: [issue(1, { labels: ['Bug'] }), issue(2)], labels: [{ name: 'Bug', color: 'red' }] }
  const { reloadIssues } = await show({ filters: filters({ labels: ['Bug'] }) })
  expect(link(2)).toBeNull()

  server = { issues: [issue(1, { labels: ['Defect'] }), issue(2)], labels: ['Another', 'Defect'].map((name) => ({ name, color: 'red' })) }
  await act(() => reloadIssues())
  expect(screen.getByRole('group', { name: 'Labels filter' }).textContent).toContain('Defect')
  expect([link(1), link(2)].map(Boolean)).toEqual([true, false])

  server = { issues: [issue(1), issue(2)], labels: [] }
  await act(() => reloadIssues())
  expect(screen.queryByRole('group', { name: 'Labels filter' })).toBeNull()
  expect(link(2)).toBeTruthy()
})

test('a board card says its priority and a calendar item its status', async () => {
  const { today } = await import('@/design-system/day')
  server!.issues = [issue(1, { priority: 'high', dueDate: today() })]
  await show({ layout: 'board' })
  expect(screen.getByText('High')).toBeTruthy()
  cleanup()
  vi.resetModules()
  await show({ layout: 'calendar' })
  expect(link(1)!.textContent).toContain('Todo')
})

test('after a priority that moves the row, focus is back on its Priority button (TCK-193)', async () => {
  server!.issues = [issue(1, { priority: 'urgent' }), issue(2, { priority: 'high' }), issue(3, { priority: 'medium' })]
  await show({ ordering: 'priority' })
  const [first] = screen.getAllByRole('button', { name: 'Priority: Urgent' })
  first!.focus()
  fireEvent.click(first!)
  await act(async () => fireEvent.click(screen.getByRole('option', { name: /Low/, hidden: true })))
  expect(screen.getAllByRole('link').map((one) => one.textContent)).toEqual(['Issue 2', 'Issue 3', 'Issue 1'])
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Priority: Low' })))
})
