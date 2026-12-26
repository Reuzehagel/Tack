// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { runIssueKey } from '@/components/issues/issue-commands'
import { useSelectionAtHand } from '@/components/issues/issue-keys'
import Commands from './-commands'

const store = vi.hoisted(() => ({ issues: [] as { number: number }[] }))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {} }))
vi.mock('@/components/issues/issue-commands', () => ({ runIssueKey: vi.fn(), useIssueCommands: () => ({ groups: [], pages: {} }) }))
vi.mock('@/components/issues/new-issue', () => ({ useNewIssue: () => () => {} }))
vi.mock('@/components/shell/app-palette', () => ({ default: () => null }))
vi.mock('@/components/shell/shortcuts-dialog', () => ({ default: () => null }))
vi.mock('@/data/comment-search', () => ({ searchComments: () => {}, useCommentMatches: () => new Map() }))
vi.mock('@/data/documents', () => ({ useDocuments: () => [] }))
vi.mock('@/data/issues', () => ({ useIssues: () => store.issues }))

const onOpen = vi.fn()
function Page({ selected = [], openIssue }: { selected?: number[]; openIssue?: number }) {
  useSelectionAtHand(selected)
  return (
    <main>
      {[3, 1, 2].map((number) => (
        <div key={number} data-issue={number}>
          <a href={`/${number}`}>{number}</a>
        </div>
      ))}
      <Commands
        open={null}
        numbers={[]}
        finalFocus={undefined}
        openIssue={openIssue}
        projectId={undefined}
        onOpenChange={() => {}}
        onOpen={onOpen}
        shortcutsOpen={false}
        onShortcutsOpenChange={() => {}}
      />
    </main>
  )
}
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key })
// The numbers of the issues I acts on, or undefined when it does nothing.
const actsOn = () => {
  vi.mocked(runIssueKey).mockClear()
  press('i')
  return vi.mocked(runIssueKey).mock.calls[0]?.[1].map((issue) => issue.number)
}

beforeEach(() => {
  store.issues = [{ number: 1 }, { number: 2 }, { number: 3 }]
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test('a key acts on the selection, else the row with focus, else the open issue, each once and in the store’s order', () => {
  const { rerender } = render(<Page />)
  expect(actsOn()).toBeUndefined()
  press('s')
  expect(onOpen).not.toHaveBeenCalled()
  rerender(<Page openIssue={3} />)
  expect(actsOn()).toEqual([3])
  document.querySelector<HTMLElement>('[data-issue="2"] a')!.focus()
  expect(actsOn()).toEqual([2])
  rerender(<Page openIssue={2} selected={[3, 1, 3]} />)
  expect(actsOn()).toEqual([1, 3])
  press('s')
  expect(onOpen.mock.calls).toEqual([['status']])
})

test('a key does nothing on an issue the store doesn’t hold', () => {
  render(<Page openIssue={9} />)
  expect(actsOn()).toBeUndefined()
  press('s')
  expect(onOpen).not.toHaveBeenCalled()
})

test('a key searches the page for the row at hand as often with many issues as with few', () => {
  render(<Page openIssue={1} />)
  const search = vi.spyOn(document, 'querySelectorAll')
  press('s')
  const few = search.mock.calls.length
  cleanup()
  store.issues = Array.from({ length: 200 }, (_, index) => ({ number: index + 1 }))
  render(<Page openIssue={1} />)
  search.mockClear()
  press('s')
  expect(onOpen).toHaveBeenCalledTimes(2)
  expect(search.mock.calls.length).toBe(few)
  search.mockRestore()
})
