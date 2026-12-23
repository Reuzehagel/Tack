// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import EditableText, { type EditableTextProps } from './editable-text'

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock('@/design-system/components/toast', () => ({ toast }))
afterEach(cleanup)

const field = () => screen.getByRole<HTMLTextAreaElement>('textbox')
const type = (value: string) => fireEvent.input(field(), { target: { value } })

function show(value: string, onSave = vi.fn<EditableTextProps['onSave']>(async () => true), maxLength = 10) {
  const element = (saved: string) => <EditableText label="Title" value={saved} onSave={onSave} maxLength={maxLength} />
  const { rerender, unmount } = render(element(value))
  return { onSave, unmount, change: (saved: string) => rerender(element(saved)) }
}

test('a cursor in the title leaves a change made elsewhere alone', () => {
  const { onSave, change } = show('v1')
  act(() => field().focus())
  change('v2')
  expect(field().value).toBe('v2')
  act(() => field().blur())
  expect(onSave).not.toHaveBeenCalled()
})

test('typing and taking it back leaves a change made elsewhere alone too', () => {
  const { onSave, change } = show('v1')
  act(() => field().focus())
  type('v1!')
  change('v2')
  type('v1')
  act(() => field().blur())
  expect(onSave).not.toHaveBeenCalled()
  expect(field().value).toBe('v2')
})

test('leaving the page with the cursor in the title saves it', () => {
  const { onSave, unmount } = show('v1')
  act(() => field().focus())
  type('typed')
  unmount()
  expect(onSave.mock.calls).toEqual([['typed', 'v1']])
})

test('Escape puts the saved title back', () => {
  const { onSave, unmount } = show('v1')
  act(() => field().focus())
  type('typed')
  fireEvent.keyDown(field(), { key: 'Escape' })
  expect(field().value).toBe('v1')
  unmount()
  expect(onSave).not.toHaveBeenCalled()
})

test('a title that failed to save stays, and Try again saves it', async () => {
  const onSave = vi.fn<EditableTextProps['onSave']>(async () => true).mockResolvedValueOnce(false)
  show('v1', onSave)
  act(() => field().focus())
  type('typed')
  await act(async () => field().blur())
  expect(field().value).toBe('typed')
  await act(async () => screen.getByRole('button', { name: 'Try again' }).click())
  expect(onSave.mock.calls).toEqual([
    ['typed', 'v1'],
    ['typed', 'v1'],
  ])
  expect(screen.queryByRole('button')).toBeNull()
})

test.each([
  ['Keep mine', [['typed', 'theirs']]],
  ['Use theirs', []],
])('a title someone else changed meanwhile asks which to keep: %s (TCK-299)', async (choice, sent) => {
  const onSave = vi.fn<EditableTextProps['onSave']>(async () => true).mockResolvedValueOnce({ current: 'theirs' })
  const { change } = show('v1', onSave)
  act(() => field().focus())
  type('typed')
  await act(async () => field().blur())
  change('theirs')
  expect(field().value).toBe('typed')
  // Looking at it again and leaving isn't a choice.
  act(() => field().focus())
  act(() => field().blur())
  await act(async () => screen.getByRole('button', { name: choice }).click())
  expect(onSave.mock.calls.slice(1)).toEqual(sent)
  expect(screen.queryByRole('button')).toBeNull()
  expect(field().value).toBe('theirs')
})

test('one refused after the page went away is offered in a toast', async () => {
  const onSave = vi.fn<EditableTextProps['onSave']>(async () => true).mockResolvedValueOnce({ current: 'theirs' })
  const { unmount } = show('v1', onSave)
  act(() => field().focus())
  type('typed')
  await act(async () => unmount())
  expect(toast).toHaveBeenCalledOnce()
  toast.mock.calls[0]![1].action.onAction()
  expect(onSave).toHaveBeenLastCalledWith('typed', 'theirs')
})

test('a full title refuses more typing and keeps the caret there', () => {
  show('0123456789')
  act(() => field().focus())
  // As a browser does: the text and the caret change, then the event.
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), '01X23456789')
  field().setSelectionRange(3, 3)
  fireEvent.input(field())
  expect(field().value).toBe('0123456789')
  expect(field().selectionStart).toBe(2)
})
