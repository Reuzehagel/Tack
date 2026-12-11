import type { Editor } from '@tiptap/react'
import type { EditorChange, TextEditorAdapter } from '@ui-sdk/core/trigger-menu'

// Connects a Tiptap editor to ui-sdk's TriggerMenu. Offsets are ProseMirror positions; text is only ever read
// inside the caret's own paragraph, where one character is one position, so the two stay in step.
export function tiptapAdapter(editor: Editor): TextEditorAdapter {
  return {
    get element() {
      return editor.isDestroyed ? undefined : (editor.view.dom as HTMLElement)
    },
    textBefore(length) {
      const { $from, from } = editor.state.selection
      if (!$from.parent.isTextblock) return null
      const start = Math.max($from.start(), from - length)
      const text = editor.state.doc.textBetween(start, from, '\n', '￼')
      // At the paragraph's start, a newline stands for the paragraph break, so `/` there counts as at a line start.
      if (start === $from.start() && start > 1 && text.length < length) return { text: `\n${text}`, offset: start - 1 }
      return { text, offset: from - text.length }
    },
    selection() {
      if (!editor.isFocused) return null
      const { from, to } = editor.state.selection
      return { start: from, end: to }
    },
    rectAt(offset) {
      const coords = editor.view.coordsAtPos(Math.min(offset, editor.state.doc.content.size))
      return { x: coords.left, y: coords.top, width: 0, height: coords.bottom - coords.top }
    },
    replace(range, content) {
      const text = typeof content === 'string' ? content : content.label
      editor.chain().focus().insertContentAt({ from: range.start, to: range.end }, text).run()
    },
    subscribe(listener) {
      const onTransaction = ({ transaction }: { transaction: Editor['state']['tr'] }) => {
        if (transaction.docChanged) {
          const step = transaction.steps[0]?.toJSON() as { from?: number; to?: number } | undefined
          const from = step?.from ?? transaction.selection.from
          const change: EditorChange = {
            type: 'input',
            inserted: transaction.doc.textBetween(from, transaction.selection.from, '\n', '￼'),
            range: { start: from, end: step?.to ?? from },
            user: transaction.getMeta('addToHistory') !== false,
          }
          listener(change)
        } else if (transaction.selectionSet) {
          listener({ type: 'selection' })
        }
      }
      editor.on('transaction', onTransaction)
      return () => {
        editor.off('transaction', onTransaction)
      }
    },
    composing() {
      return editor.view.composing
    },
  }
}
