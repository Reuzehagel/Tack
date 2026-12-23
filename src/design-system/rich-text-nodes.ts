import { Code } from '@tiptap/extension-code'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import StarterKit from '@tiptap/starter-kit'
import { safeHref, trustedImage } from './markdown'

// An image that's still uploading shows its file through a local blob: address, which is never saved.
export const isPreview = (src: unknown) => typeof src === 'string' && src.startsWith('blob:')

// Pasted pictures: browsers copy an uploaded one with its whole address, and Word's point at files on its own disk.
function pastedImage(img: HTMLElement) {
  const src = img.getAttribute('src') ?? ''
  const path = src.startsWith(`${location.origin}/`) ? src.slice(location.origin.length) : src
  if (!trustedImage(path) && !isPreview(path) && !safeHref(path)) return false
  return { src: path, alt: img.getAttribute('alt'), title: img.getAttribute('title') }
}

// `![alt](src)` inside a line of text. An image from elsewhere shows as a link to it instead.
export const ImageNode = Image.extend({
  parseHTML() {
    return [{ tag: 'img[src]', getAttrs: pastedImage }]
  },
  addAttributes() {
    // Read by pastedImage alone: an attribute's own reader would put the whole address back.
    return Object.fromEntries(['src', 'alt', 'title'].map((name) => [name, { default: null, parseHTML: () => undefined }]))
  },
  renderHTML({ node }) {
    const { src, alt, title } = node.attrs
    if (isPreview(src) || trustedImage(src)) return ['img', { src, alt, title, 'data-uploading': isPreview(src) ? '' : undefined }]
    const href = safeHref(src)
    return href ? ['a', { href, target: '_blank', rel: 'noreferrer' }, alt || href] : ['span', {}, alt || '']
  },
}).configure({ inline: true })

// Markdown's cells hold a line of text, so a pasted cell's list or heading becomes plain lines.
const cellContent = { content: 'paragraph+' }

// Every block and mark formatted text can hold, all of which parseMarkdown reads and writeMarkdown writes. Code blocks
// come from the editor, which colors them.
export const richTextNodes = [
  StarterKit.configure({ link: { openOnClick: false, autolink: true }, codeBlock: false, code: false }),
  // Code inside a link or bold text keeps both, as Markdown can.
  Code.extend({ excludes: '' }),
  TaskList,
  TaskItem.configure({ nested: true }),
  ImageNode,
  Table.configure({ renderWrapper: true }),
  TableRow,
  TableHeader.extend(cellContent),
  TableCell.extend(cellContent),
]
