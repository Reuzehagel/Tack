// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import IssueActivity from './issue-activity'
import { NewIssueContext } from './new-issue'

const { addComment, editComment, drawn, feed, store } = vi.hoisted(() => ({
  addComment: vi.fn(),
  editComment: vi.fn(async () => true),
  drawn: new Set<string>(),
  feed: { events: [] as object[] },
  store: { people: [] as object[] },
}))
const ada = { id: 'ada', name: 'Ada Lovelace', avatarUrl: null, agent: false }
const people = [ada, { ...ada, id: 'bob', name: 'Bob' }, { ...ada, id: 'cy', name: 'Cy' }]
const comment = {
  id: 1,
  kind: 'comment',
  userId: 'ada',
  createdAt: new Date().toISOString(),
  body: 'First',
  editedAt: null,
  reactions: [],
  parentId: null,
  mentions: [],
  question: null,
}
vi.mock('@/data/activity', () => ({ useActivity: () => feed.events, addComment, editComment }))
vi.mock('@/data/questions', () => ({}))
vi.mock('@/data/session', () => ({ getMe: () => ada }))
vi.mock('@/data/issues', () => ({ usePeople: () => store.people, issueKey: () => 'TCK-1' }))
vi.mock('@/design-system/components/avatar', () => ({ default: ({ name }: { name: string }) => void drawn.add(name) }))
beforeEach(() => {
  feed.events = [comment]
  store.people = people
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const show = (number: number) => render(<IssueActivity issue={{ number, updatedAt: '' } as Issue} />)
const box = (name = 'Comment') => screen.getByRole<HTMLTextAreaElement>('textbox', { name })
const type = (value: string, name?: string) => fireEvent.input(box(name), { target: { value } })

test('an unsent comment stays with its issue', () => {
  const first = show(1)
  type('Half a thought')
  first.unmount()
  const second = show(2)
  expect(box().value).toBe('')
  second.unmount()
  show(1)
  expect(box().value).toBe('Half a thought')
})

test('one kept through a reload comes without the image the reload cut off', () => {
  sessionStorage.setItem('tack-draft:comment-5-null', JSON.stringify('Look: ![Uploading shot…]()'))
  show(5)
  expect(box().value).toBe('Look: ')
})

test('what’s typed while a comment posts stays in the box', async () => {
  let posted!: (saved: boolean) => void
  addComment.mockReturnValueOnce(new Promise((resolve) => (posted = resolve)))
  show(3)
  type('one')
  fireEvent.keyDown(box(), { key: 'Enter', ctrlKey: true })
  type('one two')
  await act(async () => posted(true))
  expect(addComment).toHaveBeenCalledWith(3, 'one', null)
  expect(box().value).toBe('two')
})

test('Save waits for text, and focus goes back to the comment’s menu', async () => {
  show(4)
  const actions = screen.getByRole('button', { name: /^Comment actions for Ada Lovelace’s comment/ })
  const edit = async () => {
    fireEvent.click(actions)
    await act(async () => screen.getByRole('menuitem', { name: 'Edit', hidden: true }).click())
    act(() => box('Edit comment').focus())
  }
  await edit()
  type('  ', 'Edit comment')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
  fireEvent.keyDown(box('Edit comment'), { key: 'Escape' })
  expect(document.activeElement).toBe(actions)

  await edit()
  type('Changed', 'Edit comment')
  await act(async () => void fireEvent.keyDown(box('Edit comment'), { key: 'Enter', ctrlKey: true }))
  expect(editComment).toHaveBeenCalledWith(4, 1, 'Changed')
  expect(document.activeElement).toBe(actions)
})

test('an unsaved edit opens again after a reload, without taking the focus, and Cancel or Save drops it', async () => {
  const edit = async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Comment actions for/ }))
    await act(async () => screen.getByRole('menuitem', { name: 'Edit', hidden: true }).click())
  }
  const first = show(6)
  await edit()
  type('Half an edit', 'Edit comment')
  first.unmount()

  const second = show(6)
  expect(box('Edit comment').value).toBe('Half an edit')
  expect(document.activeElement).toBe(document.body)
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  second.unmount()

  const third = show(6)
  expect(screen.queryByRole('textbox', { name: 'Edit comment' })).toBeNull()
  await edit()
  expect(box('Edit comment').value).toBe('First')
  type('Whole edit', 'Edit comment')
  await act(async () => screen.getByRole('button', { name: 'Save' }).click())
  third.unmount()
  show(6)
  expect(screen.queryByRole('textbox', { name: 'Edit comment' })).toBeNull()
})

// A layout where every comment is far below the screen, until scrolled to.
function farBelow() {
  const waiting = new Map<Element, () => void>()
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 90_000, bottom: 90_100 } as DOMRect)
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      show: IntersectionObserverCallback
      constructor(show: IntersectionObserverCallback) {
        this.show = show
      }
      observe(element: Element) {
        waiting.set(element, () => this.show([{ isIntersecting: true } as IntersectionObserverEntry], this as never))
      }
      disconnect() {}
    },
  )
  return () => act(() => waiting.forEach((arrive) => arrive()))
}

test('a comment far off the screen has its text and its place to link to, and gets its buttons and reply box near it', () => {
  const scrollThere = farBelow()
  show(7)
  expect(document.getElementById('comment-1')!.textContent).toContain('First')
  expect(screen.queryByRole('button', { name: /^Comment actions for/ })).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Reply' })).toBeNull()
  scrollThere()
  expect(screen.getByRole('button', { name: /^Comment actions for/ })).toBeTruthy()
  expect(box('Reply').value).toBe('')
})

test('an unsent reply and an unsaved edit show in their boxes however far off the screen, and stay as a comment arrives', () => {
  sessionStorage.setItem('tack-draft:comment-8-1', JSON.stringify('Half a reply'))
  sessionStorage.setItem('tack-draft:edit-comment-1', JSON.stringify('Half an edit'))
  const scrollThere = farBelow()
  const page = show(8)
  const [reply, edit] = [box('Reply'), box('Edit comment')]
  expect([reply.value, edit.value]).toEqual(['Half a reply', 'Half an edit'])
  type('Half an edit, and more', 'Edit comment')
  feed.events = [
    { ...comment, body: 'Changed elsewhere' },
    { ...comment, id: 2, parentId: 1 },
    { ...comment, id: 3 },
  ]
  page.rerender(<IssueActivity issue={{ number: 8, updatedAt: '' } as Issue} />)
  scrollThere()
  expect(screen.getAllByRole('textbox', { name: 'Reply' })[0]).toBe(reply)
  expect(box('Edit comment')).toBe(edit)
  expect([reply.value, edit.value]).toEqual(['Half a reply', 'Half an edit, and more'])
  sessionStorage.clear()
})

test('a new comment draws no other again, and their times still move on', () => {
  vi.useFakeTimers({ now: new Date(comment.createdAt) })
  const page = show(9)
  const load = (events: object[]) => {
    drawn.clear()
    feed.events = events
    page.rerender(<IssueActivity issue={{ number: 9, updatedAt: '' } as Issue} />)
  }
  const second = { ...comment, id: 2, userId: 'bob' }
  load([comment, second])
  expect([...drawn]).toEqual(['Bob'])
  load([comment, second, { ...comment, id: 3, userId: 'cy', parentId: 2 }])
  // The reply, and the comment it answers, whose Delete says how many replies go with it.
  expect([...drawn]).toEqual(['Bob', 'Cy'])
  vi.setSystemTime(Date.parse(comment.createdAt) + 5 * 60_000)
  load([...feed.events])
  expect(document.getElementById('comment-1')!.textContent).toContain('5m ago')
})

test('another issue changing draws no comment again, until someone’s name or picture changed', () => {
  // As the app shell draws the page again then: a new people list, and a new function to open the new-issue dialog.
  const page = (loaded: object[]) => {
    drawn.clear()
    store.people = loaded
    return (
      <NewIssueContext value={() => {}}>
        <IssueActivity issue={{ number: 10, updatedAt: '' } as Issue} />
      </NewIssueContext>
    )
  }
  const { rerender } = render(page(people))
  expect([...drawn]).toEqual(['Ada Lovelace'])
  rerender(page(structuredClone(people)))
  expect([...drawn]).toEqual([])
  rerender(page([{ ...ada, name: 'Ada King' }, ...people.slice(1)]))
  expect([...drawn]).toEqual(['Ada King'])
})
