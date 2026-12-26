// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import { toast } from '@/design-system/components/toast'
import { runIssueKey, useIssueCommands } from './issue-commands'
import { focusAfter, issuesAtHand, trackPointing, useSelectionAtHand } from './issue-keys'

const { store, updateIssue } = vi.hoisted(() => ({ store: { issues: [] as object[] }, updateIssue: vi.fn() }))
vi.mock('@/data/session', () => ({ getMe: () => ({ id: 'ada' }) }))
vi.mock('@/design-system/components/toast', () => ({ toast: vi.fn() }))
vi.mock('@/data/issues', async (original) => ({
  // The real one, so the parent step is held to what counts as below an issue.
  withSubIssues: (await original<typeof import('@/data/issues')>()).withSubIssues,
  updateIssue,
  useIssues: () => store.issues,
  useProjects: () => [{ id: 1, name: 'Tack', key: 'TCK', archived: false }],
  usePeople: () => [{ id: 'ada', name: 'Ada', avatarUrl: null, agent: false }],
  useLabels: () => [{ name: 'Bug', color: 'red' }],
  isCompleted: () => false,
}))

const issue = (number: number, fields: object = {}) =>
  ({
    number,
    key: `TCK-${number}`,
    title: `Issue ${number}`,
    description: '',
    status: 'todo',
    priority: 'none',
    assigneeId: null,
    parentNumber: null,
    projectId: 1,
    dueDate: null,
    labels: [],
    relations: [],
    formerKeys: [],
    updatedAt: `2026-12-0${number}`,
    ...fields,
  }) as unknown as Issue

beforeEach(() => {
  store.issues = [issue(1, { labels: ['Bug'] }), issue(2)]
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
const commands = (...numbers: number[]) => renderHook(() => useIssueCommands(numbers)).result.current
const items = (from: ReturnType<typeof commands>, page: string) => from.pages[page]!.groups[0]!.items

test('a step changes every selected issue, and marks only what they all share', () => {
  const both = commands(1, 2)
  expect(items(both, 'status').find((item) => item.checked)?.label).toBe('Todo')
  expect(items(both, 'labels').some((item) => item.checked)).toBe(false)
  items(both, 'status').find((item) => item.label === 'Done')!.onSelect!()
  expect(updateIssue.mock.calls).toEqual([
    [1, { status: 'done' }],
    [2, { status: 'done' }],
  ])
  updateIssue.mockClear()
  items(both, 'labels')[0]!.onSelect!()
  expect(updateIssue.mock.calls).toEqual([
    [1, { labels: ['Bug'] }],
    [2, { labels: ['Bug'] }],
  ])
})

test('one issue also has what makes no sense for several, and none has nothing', () => {
  const labels = (from: ReturnType<typeof commands>) => from.groups.flatMap((group) => group.items.map((item) => item.label))
  expect(labels(commands(1))).toEqual(expect.arrayContaining(['Copy ID', 'Add sub-issue', 'Remove label Bug']))
  expect(labels(commands(1, 2))).not.toContain('Copy ID')
  expect(commands().groups).toEqual([])
})

test('the parent step leaves the issue itself out, and finds others by their key', () => {
  const found = (query: string) => commands(1).pages.parent!.search!(query).flatMap((group) => group.items.map((item) => item.prefix))
  expect(found('')).toEqual(['TCK-2'])
  expect(found('tck-2')).toEqual(['TCK-2'])
  expect(found('nothing')).toEqual([])
})

test('the parent step leaves out everything below any selected issue, in one pass over the issues', () => {
  let reads = 0
  const under = (number: number, parentNumber: number | null) =>
    Object.defineProperty(issue(number, { updatedAt: '2026-12-01' }), 'parentNumber', { get: () => (reads++, parentNumber) })
  // 4 is below 3, below 2, and listed before both; 5 has no parent.
  store.issues = [under(4, 3), under(3, 2), under(2, null), under(5, null), ...Array.from({ length: 200 }, (_, index) => under(index + 10, 5))]
  const found = commands(2, 10).pages.parent!.search!('tck-').flatMap((group) => group.items.map((item) => item.prefix))
  for (const key of ['TCK-2', 'TCK-3', 'TCK-4', 'TCK-10']) expect(found).not.toContain(key)
  expect(found).toContain('TCK-5')
  const readsFor = (...numbers: number[]) => {
    reads = 0
    commands(...numbers)
    return reads
  }
  const two = readsFor(2, 10)
  // Each selected issue's own parentNumber is read for "No parent issue"; the walk is not repeated.
  expect(readsFor(...store.issues.map((one) => (one as Issue).number))).toBeLessThan(two + store.issues.length)
})

test('Assign to me takes the issue, and gives it back when it’s yours already', () => {
  runIssueKey('me', [issue(1), issue(2, { assigneeId: 'ada' })])
  expect(updateIssue.mock.calls).toEqual([
    [1, { assigneeId: 'ada' }],
    [2, { assigneeId: 'ada' }],
  ])
  updateIssue.mockClear()
  runIssueKey('me', [issue(2, { assigneeId: 'ada' })])
  expect(updateIssue).toHaveBeenCalledWith(2, { assigneeId: null })
  runIssueKey('id', [issue(1), issue(2)])
  expect(toast).toHaveBeenCalledWith('Select one issue to copy it')
})

function List({ selected }: { selected: number[] }) {
  useSelectionAtHand(selected)
  return (
    <main>
      {[1, 2, 3].map((number) => (
        <div key={number} data-issue={number}>
          <a href={`/${number}`}>{number}</a>
        </div>
      ))}
    </main>
  )
}

test('keys act on the selection, else the row with focus, else the issue on screen', () => {
  const stop = trackPointing()
  const { rerender } = render(<List selected={[]} />)
  expect(issuesAtHand()).toEqual([])
  expect(issuesAtHand(9)).toEqual([9])
  document.querySelector<HTMLElement>('[data-issue="2"] a')!.focus()
  expect(issuesAtHand(9)).toEqual([2])
  rerender(<List selected={[1, 3]} />)
  expect(issuesAtHand(9)).toEqual([1, 3])
  cleanup()
  expect(issuesAtHand(9)).toEqual([9])
  stop()
})

test('focus returns to the issue’s row, or the one beside it once it left the list', () => {
  render(<List selected={[]} />)
  document.querySelector<HTMLElement>('[data-issue="2"] a')!.focus()
  const target = focusAfter()!
  expect(target()?.textContent).toBe('2')
  document.querySelector('[data-issue="2"]')!.remove()
  expect(target()?.textContent).toBe('3')
})
