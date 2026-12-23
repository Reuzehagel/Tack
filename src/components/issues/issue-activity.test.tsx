// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import IssueActivity from './issue-activity'

const { addComment, editComment } = vi.hoisted(() => ({ addComment: vi.fn(), editComment: vi.fn(async () => true) }))
const ada = { id: 'ada', name: 'Ada Lovelace', avatarUrl: null, agent: false }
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
vi.mock('@/data/activity', () => ({ useActivity: () => [comment], addComment, editComment }))
vi.mock('@/data/questions', () => ({}))
vi.mock('@/data/session', () => ({ getMe: () => ada }))
vi.mock('@/data/issues', () => ({ usePeople: () => [ada], usePersonName: () => () => ada.name, issueKey: () => 'TCK-1' }))
afterEach(cleanup)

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
