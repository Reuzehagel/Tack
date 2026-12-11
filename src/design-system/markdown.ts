import { TaskItem, TaskList } from '@tiptap/extension-list'
import { MarkdownManager } from '@tiptap/markdown'
import type { JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

// Reads Markdown the way RichTextEditor does, with no editor: the same blocks and marks, plus a line break for each
// newline, as people expect in a comment. Raw HTML stays text.
const manager = new MarkdownManager({ extensions: [StarterKit, TaskList, TaskItem], markedOptions: { breaks: true, gfm: true } })

export const parseMarkdown = (markdown: string): JSONContent => manager.parse(markdown)

// The words alone, blocks joined by spaces, for a one-line preview like the Inbox's.
export function markdownText(markdown: string): string {
  // Text inside a paragraph, heading or code block runs on; blocks are separate words.
  const inline = new Set(['paragraph', 'heading', 'codeBlock'])
  const words = (node: JSONContent): string =>
    node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? ' ' : (node.content ?? []).map(words).join(inline.has(node.type ?? '') ? '' : ' ')
  return words(parseMarkdown(markdown)).replace(/\s+/g, ' ').trim()
}
