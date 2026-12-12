import { TaskItem, TaskList } from '@tiptap/extension-list'
import Image from '@tiptap/extension-image'
import { MarkdownManager } from '@tiptap/markdown'
import type { JSONContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

// Only images uploaded to Tack show as pictures: another site's image would tell that site who looked, and when.
export const trustedImage = (src: unknown): src is string => typeof src === 'string' && /^\/api\/uploads\/[\w-]+$/.test(src)

// Only these links render as links; anything else, like javascript:, stays text.
export const safeHref = (href: unknown) => (typeof href === 'string' && /^(https?:|mailto:|\/|#)/i.test(href) ? href : undefined)

// `![alt](src)` inside a line of text. An image from elsewhere shows as a link to it instead.
// `uploading` marks the local preview shown while a pasted image uploads; it's never saved.
export const ImageNode = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), uploading: { default: false, rendered: false } }
  },
  renderHTML({ node }) {
    const { src, alt, title, uploading } = node.attrs
    if (uploading || trustedImage(src)) return ['img', { src, alt, title, 'data-uploading': uploading ? '' : undefined }]
    const href = safeHref(src)
    return href ? ['a', { href, target: '_blank', rel: 'noreferrer' }, alt || href] : ['span', {}, alt || '']
  },
}).configure({ inline: true })

// Reads Markdown the way RichTextEditor does, with no editor: the same blocks and marks, plus a line break for each
// newline, as people expect in a comment. Raw HTML stays text.
const manager = new MarkdownManager({ extensions: [StarterKit, TaskList, TaskItem, ImageNode], markedOptions: { breaks: true, gfm: true } })

// tiptap's paragraph lifts an image that's alone on its line out of the paragraph, as if images were blocks. Tack's are
// inline, and a document with one among the blocks is invalid (the editor throws on it), so it goes back in a paragraph.
const imagesInParagraphs = (nodes: JSONContent[]): JSONContent[] =>
  nodes.map((node) => {
    if (node.type === 'image') return { type: 'paragraph', content: [node] }
    return node.type === 'paragraph' || node.type === 'heading' || !node.content ? node : { ...node, content: imagesInParagraphs(node.content) }
  })

export const parseMarkdown = (markdown: string): JSONContent => {
  const doc = manager.parse(markdown)
  return { ...doc, content: doc.content && imagesInParagraphs(doc.content) }
}

// The words alone, blocks joined by spaces, for a one-line preview like the Inbox's.
export function markdownText(markdown: string): string {
  // Text inside a paragraph, heading or code block runs on; blocks are separate words.
  const inline = new Set(['paragraph', 'heading', 'codeBlock'])
  const words = (node: JSONContent): string =>
    node.type === 'text'
      ? (node.text ?? '')
      : node.type === 'hardBreak'
        ? ' '
        : (node.content ?? []).map(words).join(inline.has(node.type ?? '') ? '' : ' ')
  return words(parseMarkdown(markdown)).replace(/\s+/g, ' ').trim()
}

// The image files in a paste or a drop.
export const imageFiles = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'))

// A file's name without its extension, as an image's alt text, minus the brackets that would end `![…]` early.
export const altText = (file: File) => file.name.replace(/\.[^.]*$/, '').replace(/[[\]\\]/g, '') || 'image'
