// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Editor } from '@tiptap/react'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import RichTextEditor, { type RichTextEditorProps } from './rich-text-editor'

const uploaded = '/api/uploads/0b7c2f4e-1d2a-4c3b-9e8f-112233445566'
const table = 'Results\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nUse <Dialog> now'

beforeAll(() => {
  // jsdom lays nothing out: these are the measurements ProseMirror asks for.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  document.elementFromPoint = () => null
  URL.createObjectURL = () => 'blob:http://localhost/preview'
  URL.revokeObjectURL = () => {}
})
beforeEach(() => sessionStorage.clear())
afterEach(cleanup)

function show(value: string, props: Partial<RichTextEditorProps> = {}) {
  const onCommit = vi.fn<RichTextEditorProps['onCommit']>(() => Promise.resolve(true))
  const at = (next: string) => <RichTextEditor label="Content" value={next} onCommit={onCommit} {...props} />
  const view = render(at(value))
  const box = screen.getByRole('textbox', { name: 'Content' })
  const { editor } = box as HTMLElement & { editor: Editor }
  return {
    ...view,
    onCommit,
    box,
    editor,
    receive: (next: string) => view.rerender(at(next)),
    // Clicks in, does something, and clicks out.
    visit: (edit: () => void = () => {}) =>
      act(async () => {
        box.focus()
        editor.commands.setTextSelection(editor.state.doc.content.size)
        edit()
        box.blur()
      }),
  }
}

// jsdom has no DataTransfer.
const clipboard = (files: File[], text: Record<string, string> = {}) => ({
  files,
  items: [],
  types: Object.keys(text),
  getData: (type: string) => text[type] ?? '',
})

test('a click in and out saves nothing, and an edit leaves the rest as it was (TCK-229)', async () => {
  const { visit, onCommit, editor, box } = show(table)
  expect(box.querySelectorAll('th, td')).toHaveLength(4)
  await visit()
  expect(onCommit).not.toHaveBeenCalled()
  await visit(() => editor.commands.insertContent('!'))
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(`${table}!`, table)
})

test('someone else’s paragraph shows while the cursor is in the text, and undo doesn’t delete it (TCK-231, TCK-279)', async () => {
  const { visit, onCommit, editor, receive, box } = show('v1')
  await visit(() => editor.commands.insertContent(' typed'))
  act(() => box.focus())
  receive('v1 typed\n\nagent')
  expect(box.textContent).toBe('v1 typedagent')
  await visit(() => editor.commands.undo())
  expect(onCommit).toHaveBeenLastCalledWith('v1\n\nagent', expect.anything())
})

test('a save that fails offers to try again (TCK-232)', async () => {
  const { visit, onCommit, editor, receive, box } = show('v1')
  onCommit.mockResolvedValueOnce(false)
  await visit(() => editor.commands.insertContent(' typed'))
  receive('v1 typed')
  receive('v1')
  expect(box.textContent).toBe('v1 typed')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
  expect(onCommit).toHaveBeenLastCalledWith('v1 typed', expect.anything())
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
})

test('text saves while an image uploads, and undoing after takes the image out whole (TCK-274, TCK-279)', async () => {
  let finish!: (url: string) => void
  const { visit, onCommit, editor, box } = show('v1', { uploadImage: () => new Promise((resolve) => (finish = resolve)) })
  await visit(() => {
    fireEvent.paste(box, { clipboardData: clipboard([new File(['x'], 'shot.png', { type: 'image/png' })]) })
    editor.commands.insertContent(' typed')
  })
  expect(onCommit).toHaveBeenLastCalledWith('v1 typed', expect.anything())
  await act(async () => finish(uploaded))
  expect(onCommit).toHaveBeenLastCalledWith(`v1![shot](${uploaded}) typed`, expect.anything())
  await visit(() => editor.commands.undo())
  expect(onCommit.mock.lastCall![0]).not.toContain('blob:')
  expect(onCommit).toHaveBeenLastCalledWith('v1', expect.anything())
  await visit(() => editor.commands.redo())
  expect(onCommit).toHaveBeenLastCalledWith(`v1![shot](${uploaded}) typed`, expect.anything())
})

test('an image still uploading when the page goes away is stored with the text (TCK-274)', async () => {
  let finish!: (url: string) => void
  const { onCommit, box, unmount } = show('v1', { uploadImage: () => new Promise((resolve) => (finish = resolve)), draftKey: 'document-1' })
  await act(async () => fireEvent.paste(box, { clipboardData: clipboard([new File(['x'], 'shot.png', { type: 'image/png' })]) }))
  unmount()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await act(async () => finish(uploaded))
  expect(onCommit).toHaveBeenLastCalledWith(`![shot](${uploaded})v1`, expect.anything())
})

test('a paste with words and a picture of them pastes the words (TCK-282)', async () => {
  const uploadImage = vi.fn(() => new Promise<string>(() => {}))
  const { visit, onCommit, box } = show('', { uploadImage })
  const picture = new File(['x'], 'image.png', { type: 'image/png' })
  await visit(() =>
    fireEvent.paste(box, {
      clipboardData: clipboard([picture], { 'text/plain': 'A\tB', 'text/html': '<table><tr><td>A</td><td>B</td></tr></table>' }),
    }),
  )
  expect(uploadImage).not.toHaveBeenCalled()
  expect(onCommit).toHaveBeenLastCalledWith('| A | B |\n| --- | --- |', expect.anything())
})

test('a picture copied from a comment stays a picture (TCK-284)', async () => {
  const { visit, onCommit, box } = show('')
  await visit(() => fireEvent.paste(box, { clipboardData: clipboard([], { 'text/html': `<img src="${location.origin}${uploaded}" alt="shot">` }) }))
  expect(onCommit).toHaveBeenLastCalledWith(`![shot](${uploaded})`, expect.anything())
})
