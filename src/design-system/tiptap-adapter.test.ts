// @vitest-environment jsdom
import { Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { afterEach, expect, test } from 'vitest'
import { tiptapAdapter } from './tiptap-adapter'

let editor: Editor
afterEach(() => editor.destroy())

const caretAtEnd = () => editor.commands.setTextSelection(editor.state.doc.content.size - 1)

test('text before the caret maps one character to one position', () => {
  editor = new Editor({ extensions: [StarterKit], content: '<p>Hello /he</p>' })
  caretAtEnd()
  const before = tiptapAdapter(editor).textBefore(4)!
  expect(before.text).toBe(' /he')
  expect(editor.state.doc.textBetween(before.offset, before.offset + before.text.length)).toBe(' /he')
})

test('at the start of a later paragraph, a newline stands for the break', () => {
  editor = new Editor({ extensions: [StarterKit], content: '<p>First</p><p>/</p>' })
  caretAtEnd()
  const before = tiptapAdapter(editor).textBefore(10)!
  expect(before.text).toBe('\n/')
  // The slash itself still sits at offset + 1, so replacing [offset + 1, caret) removes exactly "/".
  expect(editor.state.doc.textBetween(before.offset + 1, editor.state.selection.from)).toBe('/')
})

test('the start of the text counts as a line start too', () => {
  editor = new Editor({ extensions: [StarterKit], content: '<p>/</p>' })
  caretAtEnd()
  expect(tiptapAdapter(editor).textBefore(10)).toEqual({ text: '\n/', offset: 0 })
})
