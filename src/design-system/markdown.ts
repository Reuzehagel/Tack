import type { JSONContent } from '@tiptap/react'
import { Lexer, type Token, Tokenizer, type Tokens } from 'marked'

// Only images uploaded to Tack show as pictures: another site's image would tell that site who looked, and when.
export const trustedImage = (src: unknown): src is string => typeof src === 'string' && /^\/api\/uploads\/[\w-]+$/.test(src)

// Only these links render as links; anything else, like javascript:, stays text.
export const safeHref = (href: unknown) => (typeof href === 'string' && /^(https?:|mailto:|\/|#)/i.test(href) ? href : undefined)

// marked's tokenizer, reading what the editor has no block or mark for as the text it is, so nothing goes missing:
// HTML tags (<br> and <u> aside), footnotes, and the cells of a table row longer than its header.
class TextTokenizer extends Tokenizer {
  override html() {
    return undefined
  }

  override tag(src: string) {
    const tag = super.tag(src)
    if (!tag) return undefined
    const lineBreak = /^<br\s*\/?>\n?/i.exec(src)
    if (lineBreak) return { type: 'br', raw: lineBreak[0] } as unknown as Tokens.Tag
    const underline = /^<u>([\s\S]+?)<\/u>/i.exec(src)
    if (underline) {
      return { type: 'underline', raw: underline[0], text: underline[1], tokens: this.lexer.inlineTokens(underline[1]!) } as unknown as Tokens.Tag
    }
    return { type: 'text', raw: tag.raw, text: tag.raw } as unknown as Tokens.Tag
  }

  override link(src: string) {
    const link = super.link(src)
    if (link?.type !== 'link') return link
    // marked drops the backslashes of `\[` in a link's words before reading them, which then read as another link.
    this.lexer.state.inLink = true
    const tokens = this.lexer.inlineTokens(this.rules.inline.link.exec(src)![1]!)
    this.lexer.state.inLink = false
    return { ...link, tokens }
  }

  override def(src: string) {
    const def = super.def(src)
    // marked drops a second definition of the same name, and reads a footnote's text as an address.
    return def && !def.tag.startsWith('^') && !this.lexer.tokens.links[def.tag] ? def : undefined
  }

  override table(src: string) {
    const table = super.table(src)
    if (!table) return undefined
    const cells = (line: string) =>
      line
        .trim()
        .replace(/^\||(?<!\\)\|$/g, '')
        .split(/(?<!\\)\|/).length
    const lines = table.raw.split('\n').map((line) => {
      if (cells(line) <= table.header.length) return line
      // Too many cells: a | meant as part of a code span, which GitHub would cut there, or cells the header lacks.
      const joined = line.replace(/(?<![\\`])(`+)(?!`)(.*?[^`])\1(?!`)/g, (code) => code.replace(/(?<!\\)\|/g, '\\|'))
      return cells(joined) === table.header.length ? joined : line
    })
    const missing = Math.max(...lines.map(cells)) - table.header.length
    if (missing > 0) {
      lines[0] = `${lines[0]!.trimEnd().replace(/(?<!\\)\|$/, '')} |${'  |'.repeat(missing)}`
      lines[1] = `${lines[1]!.trimEnd().replace(/\|$/, '')} |${' --- |'.repeat(missing)}`
    }
    const whole = super.table(lines.join('\n'))
    return whole ? { ...whole, raw: table.raw } : table
  }
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return entities[name] ?? whole
    const code = decimal ? Number(decimal) : parseInt(hex!, 16)
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
  })

type Mark = NonNullable<JSONContent['marks']>[number]

const sameMarks = (a: Mark[] = [], b: Mark[] = []) =>
  a.length === b.length && a.every((mark, index) => JSON.stringify(mark) === JSON.stringify(b[index]))

const markNames: Record<string, string> = { strong: 'bold', em: 'italic', del: 'strike', underline: 'underline' }

// A line's tokens as text nodes, line breaks and images. `marks` are those around them, innermost first.
function inline(tokens: Token[], marks: Mark[] = []): JSONContent[] {
  const withMark = (mark: Mark) => (marks.some((one) => one.type === mark.type) ? marks : [mark, ...marks])
  const nodes = tokens.flatMap((token): JSONContent[] => {
    const text = (value: string, on = marks): JSONContent[] => (value ? [{ type: 'text', text: value, ...(on.length > 0 && { marks: on }) }] : [])
    switch (token.type) {
      case 'text':
        return (token as Tokens.Text).tokens ? inline((token as Tokens.Text).tokens!, marks) : text(decode(token.text as string))
      case 'escape':
        return text(token.text as string)
      case 'codespan':
        return text(token.text as string, withMark({ type: 'code' }))
      case 'br':
        return [{ type: 'hardBreak' }]
      case 'image':
        return [
          {
            type: 'image',
            attrs: { src: token.href, alt: token.text, title: token.title ?? null },
            ...(marks.length > 0 && { marks }),
          } as JSONContent,
        ]
      case 'link':
        return inline(token.tokens ?? [], withMark({ type: 'link', attrs: { href: token.href, ...(token.title && { title: token.title }) } }))
      default: {
        const mark = markNames[token.type]
        const { tokens: inside } = token as Tokens.Generic
        return mark && inside ? inline(inside, withMark({ type: mark })) : text(token.raw)
      }
    }
  })
  return nodes.reduce<JSONContent[]>((merged, node) => {
    const last = merged.at(-1)
    if (last?.type === 'text' && node.type === 'text' && sameMarks(last.marks, node.marks)) last.text = `${last.text}${node.text}`
    else merged.push(node)
    return merged
  }, [])
}

const paragraph = (content: JSONContent[]): JSONContent => {
  // A lone &nbsp; is how an empty line is written.
  const empty = content.length === 0 || (content.length === 1 && content[0]!.type === 'text' && content[0]!.text === '\u00a0')
  return empty ? { type: 'paragraph' } : { type: 'paragraph', content }
}

const emptyTask = /^\[([ xX])\]\s*$/

// One list item, as a task when it has a checkbox. A numbered item can't be one, so its checkbox stays text.
function listItem(item: Tokens.ListItem, ordered: boolean): { task: boolean; node: JSONContent } {
  let tokens = item.tokens
  let box: string | undefined
  if (tokens[0]?.type === 'checkbox') {
    box = tokens[0].raw
    tokens = tokens.slice(1)
  } else if (tokens[0] && 'tokens' in tokens[0] && tokens[0].tokens?.[0]?.type === 'checkbox') {
    box = tokens[0].tokens[0].raw
    tokens = [{ ...tokens[0], tokens: tokens[0].tokens.slice(1) } as Token, ...tokens.slice(1)]
  } else if (!ordered && (tokens[0]?.type === 'text' || tokens[0]?.type === 'paragraph') && emptyTask.test(tokens[0].text as string)) {
    box = tokens[0].text as string
    tokens = [{ ...tokens[0], tokens: [] } as Token, ...tokens.slice(1)]
  }
  const content = blocks(tokens)
  if (content[0]?.type !== 'paragraph') content.unshift({ type: 'paragraph' })
  if (box && ordered) content[0] = { type: 'paragraph', content: inline([{ type: 'text', raw: box, text: box }, ...paragraphTokens(tokens[0])]) }
  return box && !ordered
    ? { task: true, node: { type: 'taskItem', attrs: { checked: !box.startsWith('[ ]') }, content } }
    : { task: false, node: { type: 'listItem', content } }
}

const paragraphTokens = (token: Token | undefined): Token[] =>
  token?.type === 'text' || token?.type === 'paragraph' ? ((token as Tokens.Paragraph).tokens ?? [token]) : []

function block(token: Token): JSONContent[] {
  switch (token.type) {
    case 'space':
    case 'checkbox':
      return []
    case 'paragraph':
    case 'text':
      return [paragraph(inline(paragraphTokens(token)))]
    case 'heading':
      return [{ type: 'heading', attrs: { level: token.depth }, content: inline(token.tokens ?? []) }]
    case 'code':
      return [
        {
          type: 'codeBlock',
          attrs: { language: token.lang || null },
          ...(token.text && { content: [{ type: 'text', text: token.text as string }] }),
        },
      ]
    case 'hr':
      return [{ type: 'horizontalRule' }]
    case 'blockquote': {
      const content = blocks(token.tokens ?? [])
      return [{ type: 'blockquote', content: content.length > 0 ? content : [{ type: 'paragraph' }] }]
    }
    case 'list': {
      // Tasks and bullets in one Markdown list are separate lists in the editor.
      const lists: JSONContent[] = []
      const ordered = Boolean(token.ordered)
      for (const item of token.items as Tokens.ListItem[]) {
        const { task, node } = listItem(item, ordered)
        const type = task ? 'taskList' : ordered ? 'orderedList' : 'bulletList'
        const last = lists.at(-1)
        if (last?.type === type) last.content!.push(node)
        else lists.push({ type, ...(ordered && { attrs: { start: token.start as number } }), content: [node] })
      }
      return lists
    }
    case 'table': {
      const row = (cells: Tokens.TableCell[]): JSONContent => ({
        type: 'tableRow',
        content: cells.map((cell) => ({
          type: cell.header ? 'tableHeader' : 'tableCell',
          attrs: { align: cell.align },
          content: [paragraph(inline(cell.tokens))],
        })),
      })
      return [{ type: 'table', content: [token.header as Tokens.TableCell[], ...(token.rows as Tokens.TableCell[][])].map(row) }]
    }
    default:
      return [paragraph([{ type: 'text', text: token.raw.trim() }])]
  }
}

const blocks = (tokens: Token[]) => tokens.flatMap(block)

// A passage of the text with the blocks it reads as, and how many empty lines (as paragraphs) come before it.
export type Passage = { start: number; end: number; nodes: JSONContent[]; emptyBefore: number; definition: boolean }

// The text's top-level blocks in order, each with where it stands in the text. A newline is a line break, as people
// expect in a comment.
export function readPassages(markdown: string): Passage[] {
  const passages: Passage[] = []
  let at = 0
  let empty = 0
  for (const token of new Lexer({ gfm: true, breaks: true, tokenizer: new TextTokenizer() }).lex(markdown)) {
    if (token.type === 'space') continue
    // An indented block keeps its indent.
    const raw = token.raw.replace(/^\n+|\s+$/g, '')
    const start = markdown.indexOf(raw, at)
    // marked rewrites a little of what it reads (a tab in a list), and then the text isn't found: such a passage has
    // no place of its own, and is always written anew.
    const end = start === -1 ? -1 : start + raw.length
    const newlines = start === -1 ? 0 : (markdown.slice(at, start).match(/\n/g)?.length ?? 0)
    empty += Math.max(Math.floor(newlines / 2) - 1, 0)
    if (end !== -1) at = end
    const nodes = block(token)
    if (nodes.length === 1 && nodes[0]!.type === 'paragraph' && !nodes[0]!.content) {
      empty++
      continue
    }
    passages.push({ start, end, nodes, emptyBefore: passages.length === 0 ? 0 : empty, definition: token.type === 'def' })
    empty = 0
  }
  return passages
}

// Reads Markdown into Tiptap JSON with no editor, the way RichTextEditor and Markdown both show it.
export function parseMarkdown(markdown: string): JSONContent {
  const content = readPassages(markdown.replace(/\r\n?/g, '\n')).flatMap(({ nodes, emptyBefore }) => [
    ...Array.from({ length: emptyBefore }, () => ({ type: 'paragraph' })),
    ...nodes,
  ])
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] }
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

export const imageFiles = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((file) => file.type.startsWith('image/'))

// The images on a clipboard, unless it holds text too: Office puts a picture of the copied cells beside them. A file
// copied from a folder can bring its own name as text, which doesn't count.
export function pastedImages(data: DataTransfer | null) {
  const files = imageFiles(data)
  const text = data?.getData('text/plain').trim()
  return text && !files.some((file) => file.name === text) ? [] : files
}

// Where the words typed as a link's address lead, or undefined when it's no address a link can hold.
export function linkAddress(typed: string): string | undefined {
  const text = typed.trim()
  if (!text || /\s/.test(text)) return undefined
  if (safeHref(text)) return text
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(text)) return `mailto:${text}`
  // "localhost:3000/x" has a port, "javascript:x" and "ftp://x" a scheme.
  if (/^[a-z][a-z\d+.-]*:(?!\d+(?:[/?#]|$))/i.test(text)) return undefined
  const local = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[\da-f:]+\])(?=[:/?#]|$)/i.test(text)
  const url = `${local ? 'http' : 'https'}://${text}`
  return URL.canParse(url) ? url : undefined
}

// A file's name without its extension, as an image's alt text, minus the brackets that would end `![…]` early.
export const altText = (file: File) => file.name.replace(/\.[^.]*$/, '').replace(/[[\]\\]/g, '') || 'image'
