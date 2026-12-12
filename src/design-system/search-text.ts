import { markdownText } from './markdown'

// Markdown read as its words is slow to redo on every keystroke over every issue, so each text is read once. Edited
// texts leave old entries behind; past the limit the cache starts over.
const read = new Map<string, string>()
const limit = 2000

// A Markdown text's words, as search reads it: what people see, not `**` or a link's address.
export function searchableText(markdown: string): string {
  let text = read.get(markdown)
  if (text === undefined) {
    if (read.size >= limit) read.clear()
    text = markdownText(markdown)
    read.set(markdown, text)
  }
  return text
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Whether `text` holds `query`, ignoring case and the spaces around it.
export const holds = (text: string, query: string) => query.trim() !== '' && text.toLowerCase().includes(query.trim().toLowerCase())

// The words around the first place `text` holds `query`, for a search result: "…redirects to the login page after…".
// It starts a few words before the match, so the row's ellipsis can cut the end. Undefined when it isn't there.
export function excerpt(text: string, query: string, before = 16): string | undefined {
  const needle = query.trim()
  if (!needle) return undefined
  const at = text.search(new RegExp(escape(needle), 'i'))
  if (at < 0) return undefined
  if (at <= before) return text
  // Start at a word: the first space within the lead, so the snippet never opens on half a word.
  const space = text.indexOf(' ', at - before)
  const start = space >= 0 && space < at ? space + 1 : at
  return `…${text.slice(start)}`
}
