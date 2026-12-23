import { Fragment, type Mark, type Node, type Schema } from '@tiptap/pm/model'
import { parseMarkdown, readPassages } from './markdown'
import { shared } from './merge-text'

// How a line of text is tried, plainest first: the first that reads back as it was is the one written. So `snake_case`
// stays itself, and `# channel` typed as words gets its backslash.
type Style = { escape: boolean; lineBreak: '\n' | '<br>'; italic: '*' | '_'; plain?: boolean }

const styles: Style[] = [
  { escape: false, lineBreak: '\n', italic: '*' },
  { escape: false, lineBreak: '<br>', italic: '*' },
  { escape: true, lineBreak: '\n', italic: '*' },
  { escape: true, lineBreak: '<br>', italic: '*' },
  { escape: true, lineBreak: '<br>', italic: '_' },
  // Markdown can't put every emphasis everywhere, as in a**"b"**c. The words matter more than their weight.
  { escape: true, lineBreak: '<br>', italic: '*', plain: true },
]

const emphasis = ['bold', 'italic', 'strike', 'underline']
const isEmphasis = (mark: Mark) => emphasis.includes(mark.type.name)
const has = (node: Node, name: string) => node.marks.some((mark) => mark.type.name === name)
const without = (node: Node, drop: (mark: Mark) => boolean) => node.mark(node.marks.filter((mark) => !drop(mark)))

// A line's content as Markdown can hold it: no image still uploading, no space at its end, no emphasis on the spaces
// around a word (`**bold **` isn't bold).
function tidy(parent: Node): Node[] {
  let nodes: Node[] = []
  parent.forEach((node) => {
    if (node.type.name === 'image' && String(node.attrs.src).startsWith('blob:')) return
    if (node.isText) nodes.push(...(/[\r\n]/.test(node.text!) ? [node.type.schema.text(node.text!.replace(/[\r\n]+/g, ' '), node.marks)] : [node]))
    else nodes.push(node.type.name === 'hardBreak' ? node.mark([]) : node)
  })
  for (const name of emphasis) {
    const outside = (node?: Node) => !node || !has(node, name)
    for (const fromEnd of [false, true]) {
      nodes = nodes.flatMap((node, index) => {
        if (!node.isText || !has(node, name) || has(node, 'code')) return [node]
        // Whitespace alone at an edge leaves its neighbor at the edge, so look past it.
        const step = fromEnd ? 1 : -1
        let beside = index + step
        while (nodes[beside]?.isText && !outside(nodes[beside]) && !nodes[beside]!.text!.trim()) beside += step
        if (!outside(nodes[beside])) return [node]
        const bare = without(node, (mark) => mark.type.name === name)
        const length = fromEnd ? node.text!.trimEnd().length : node.text!.length - node.text!.trimStart().length
        if (!node.text!.trim()) return [bare]
        if (length === (fromEnd ? node.text!.length : 0)) return [node]
        return fromEnd ? [node.cut(0, length), bare.cut(length)] : [bare.cut(0, length), node.cut(length)]
      })
    }
  }
  for (let last = nodes.at(-1); last?.isText && !has(last, 'code') && /\s$/.test(last.text!); last = nodes.at(-1)) {
    const text = last.text!.trimEnd()
    nodes.pop()
    if (text) nodes.push(last.cut(0, text.length))
  }
  const merged: Node[] = []
  Fragment.fromArray(nodes).forEach((node) => merged.push(node))
  return merged
}

const escapeText = (text: string) =>
  text
    .replace(/[\\*`~[\]<]/g, '\\$&')
    // A link right after it would be an image.
    .replace(/!$/, '\\!')
    // Inside a word, _ is only a character.
    .replace(/_/g, (_, at: number) => (/\w/.test(text[at - 1] ?? '') && /\w/.test(text[at + 1] ?? '') ? '_' : '\\_'))
    .replace(/&(?=#|[a-z])/gi, '&amp;')
    // An address left as words, since the editor would have made it a link.
    .replace(/(https?|ftp)(?=:\/\/)/gi, '$1\\')
    .replace(/www(?=\.)/gi, '$&\\')
    .replace(/(?<=[\w.+-])@(?=[\w-])/g, '\\@')
    .replace(/\u00a0/g, '&nbsp;')

const escapeLineStart = (line: string, inTable: boolean) =>
  line
    .replace(/^\s/, (space) => (space === '\u00a0' ? '&nbsp;' : `&#${space.charCodeAt(0)};`))
    .replace(inTable ? /^([-+=>#:])/ : /^([-+=>#:|])/, '\\$1')
    .replace(/^(\d{1,9})([.)])/, '$1\\$2')

const longestRun = (text: string, char: string) => Math.max(0, ...[...text.matchAll(new RegExp(`${char}+`, 'g'))].map(([run]) => run.length))

function codeSpan(text: string) {
  const fence = '`'.repeat(longestRun(text, '`') === 1 ? 2 : longestRun(text, '`') + 1)
  const pad = /^`|`$|^ .*\S.* $/.test(text) ? ' ' : ''
  return `${fence}${pad}${text}${pad}${fence}`
}

const address = (href: string) => (/[\s()<>\\]/.test(href) ? `<${href.replace(/[\\<>]/g, '\\$&').replace(/[\r\n]/g, '')}>` : href)
const target = (href: unknown, title: unknown) => `(${address(String(href ?? ''))}${title ? ` "${String(title).replace(/["\\]/g, '\\$&')}"` : ''})`

function writeInline(nodes: Node[], style: Style): string {
  let out = ''
  for (let index = 0; index < nodes.length;) {
    const node = nodes[index]!
    // The mark around the longest stretch from here goes outside, so each opens and closes once.
    let mark: Mark | undefined
    let length = 1
    for (const one of node.marks) {
      if (one.type.name === 'code' || (style.plain && isEmphasis(one))) continue
      let reach = 1
      while (nodes[index + reach] && one.isInSet(nodes[index + reach]!.marks)) reach++
      if (!mark || reach > length) [mark, length] = [one, reach]
    }
    if (!mark) {
      if (node.type.name === 'hardBreak') out += style.lineBreak
      else if (node.type.name === 'image')
        out += `![${String(node.attrs.alt ?? '')
          .replace(/\\+$/, '')
          .replace(/[[\]]/g, '\\$&')}]${target(node.attrs.src, node.attrs.title)}`
      else if (node.isText) out += has(node, 'code') ? codeSpan(node.text!) : style.escape ? escapeText(node.text!) : node.text!
      index++
      continue
    }
    const inside = nodes.slice(index, index + length).map((one) => without(one, (other) => other.eq(mark!)))
    const text = writeInline(inside, style)
    const { href, title } = mark.attrs as { href?: string; title?: string }
    if (mark.type.name === 'link') {
      const bare = !style.escape && !title && [text, `mailto:${text}`, `http://${text}`].includes(href ?? '')
      out += bare ? text : `[${text}]${target(href, title)}`
    } else if (mark.type.name === 'underline') out += `<u>${text}</u>`
    else {
      const edge = mark.type.name === 'bold' ? '**' : mark.type.name === 'strike' ? '~~' : style.italic
      out += `${edge}${text}${edge}`
    }
    index += length
  }
  return out
}

const indent = (text: string, by: string) => text.replace(/\n(?=[^\n])/g, `\n${by}`)

// Where a line of text stands, as Markdown around it, since that decides what its first characters mean.
type Place = { block: string; around: (text: string) => string; oneLine?: boolean }

const alone: Place = { block: 'paragraph', around: (text) => text }
const inItem: Place = { block: 'bulletList', around: (text) => `- ${indent(text, '  ')}` }
const inTask: Place = { block: 'taskList', around: (text) => `- [ ] ${indent(text, '  ')}` }
const inHeading: Place = { block: 'heading', around: (text) => `# ${text}`, oneLine: true }
const cellText = (text: string) => text.replace(/\|/g, '\\|')
const inCell: Place = { block: 'table', around: (text) => `| ${cellText(text)} |\n| --- |`, oneLine: true }

// Each textblock of a document, whatever it stands in.
function textblocks(node: Node): Node[] {
  if (node.isTextblock) return [node]
  const found: Node[] = []
  node.forEach((child) => found.push(...textblocks(child)))
  return found
}

function writeText(block: Node, places: Place[], strict: boolean): string {
  const nodes = tidy(block)
  if (nodes.length === 0) return ''
  const schema = block.type.schema
  const broken = nodes.some((node) => node.type.name === 'hardBreak')
  const usable = styles.filter(
    (style) =>
      (style.escape || !strict) &&
      (broken
        ? style.lineBreak === '<br>' || !places.some((place) => place.oneLine)
        : style.lineBreak === '\n' || style.italic === '_' || style.plain),
  )
  let text = ''
  for (const style of usable) {
    text = writeInline(nodes, style)
    if (style.escape)
      text = text
        .split('\n')
        .map((line) => escapeLineStart(line, places.includes(inCell)))
        .join('\n')
    if (style.escape && places.includes(inHeading)) text = text.replace(/(?<!\\)#+$/, '\\$&')
    const wanted = Fragment.fromArray(style.plain ? nodes.map((node) => without(node, isEmphasis)) : nodes)
    const reads = places.every((place) => {
      const read = schema.nodeFromJSON(parseMarkdown(place.around(text)))
      const found = textblocks(read)
      return read.childCount === 1 && read.firstChild!.type.name === place.block && found.length === 1 && found[0]!.content.eq(wanted)
    })
    if (reads) break
  }
  return text
}

const lists = ['bulletList', 'orderedList', 'taskList']
const isEmpty = (node: Node) => node.type.name === 'paragraph' && tidy(node).length === 0
const markerOf = (text: string) => /^ {0,3}(?:([-*+])|\d{1,9}([.)]))(?:\s|$)/.exec(text)?.slice(1).find(Boolean)

type Context = { item?: 'listItem' | 'taskItem'; strict: boolean }

function writeTable(table: Node, { strict }: Context): string {
  // Merged cells, which only a pasted table has, become the first of their cells and empty ones.
  const grid: string[][] = []
  const aligns: string[] = []
  table.forEach((row, _, at) => {
    grid[at] ??= []
    let column = 0
    row.forEach((cell) => {
      while (grid[at]![column] !== undefined) column++
      const lines: string[] = []
      cell.forEach((block) => lines.push(writeText(block, [inCell], strict)))
      const { colspan = 1, rowspan = 1, align } = cell.attrs as { colspan?: number; rowspan?: number; align?: string | null }
      for (let down = 0; down < rowspan && at + down < table.childCount; down++) {
        grid[at + down] ??= []
        for (let across = 0; across < colspan; across++) grid[at + down]![column + across] = down + across === 0 ? cellText(lines.join('<br>')) : ''
      }
      if (at === 0 || (align && !aligns[column])) aligns[column] = align ?? ''
      column += colspan
    })
  })
  const width = Math.max(...grid.map((row) => row.length))
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  const rows = grid.map((row) => line(Array.from({ length: width }, (_, column) => row[column] ?? '')))
  const rule = line(Array.from({ length: width }, (_, column) => ({ left: ':--', center: ':-:', right: '--:' })[aligns[column] ?? ''] ?? '---'))
  return [rows[0], rule, ...rows.slice(1)].join('\n')
}

function writeBlock(node: Node, context: Context, marker = '-'): string {
  switch (node.type.name) {
    case 'heading':
      return `${'#'.repeat(node.attrs.level as number)} ${writeText(node, [inHeading], context.strict)}`.trimEnd()
    case 'codeBlock': {
      const language = String(node.attrs.language ?? '')
      const char = language.includes('`') ? '~' : '`'
      const fence = char.repeat(Math.max(3, longestRun(node.textContent, char) + 1))
      return `${fence}${language}\n${node.textContent}${node.textContent ? '\n' : ''}${fence}`
    }
    case 'horizontalRule':
      // "- ---" would be a rule of its own.
      return context.item ? '***' : '---'
    case 'blockquote':
      return writeBlocks(node, { ...context, item: undefined })
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n')
    case 'table':
      return writeTable(node, context)
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const items: string[] = []
      node.forEach((item, _, index) => {
        const lead = node.type.name === 'orderedList' ? `${((node.attrs.start as number) ?? 1) + index}${marker} ` : `${marker} `
        const task = item.type.name === 'taskItem'
        const body = writeBlocks(item, { ...context, item: task ? 'taskItem' : 'listItem' })
        items.push(
          `${lead}${task ? `[${item.attrs.checked ? 'x' : ' '}]${body.startsWith('\n') ? '' : ' '}` : ''}${indent(body, ' '.repeat(lead.length))}`.trimEnd(),
        )
      })
      return items.join('\n')
    }
    default:
      return node.isTextblock ? writeText(node, places[context.item ?? 'none'], context.strict) : node.textContent
  }
}

const places = { none: [alone], listItem: [alone, inItem], taskItem: [alone, inTask] }

const pickMarker = (node: Node, taken: (string | undefined)[]) =>
  (node.type.name === 'orderedList' ? ['.', ')'] : ['-', '*', '+']).find((marker) => !taken.includes(marker)) ??
  (node.type.name === 'orderedList' ? '.' : '-')

// The blocks inside another one: a quote or a list item.
function writeBlocks(parent: Node, context: Context): string {
  const children: Node[] = []
  parent.forEach((child) => children.push(child))
  let out = ''
  let marker: string | undefined
  children.forEach((child, index) => {
    const before = children[index - 1]
    const isList = lists.includes(child.type.name)
    marker = isList ? pickMarker(child, before && lists.includes(before.type.name) ? [marker] : []) : undefined
    let text = writeBlock(child, context, marker)
    if (isEmpty(child)) {
      const task = parent.type.name === 'taskItem' && index === 0
      // An item can start with a block that isn't a line of text, and a task with nothing written yet.
      if (index === 0 && (children.length === 1 || task || (context.item && children[1]!.type.name !== 'paragraph'))) text = ''
      else text = '&nbsp;'
    }
    if (index === 0) {
      out = text
      return
    }
    if (index === 1 && out === '' && parent.type.name !== 'taskItem') {
      out = text
      return
    }
    // A list goes right under its item's words, unless it would read as more of them.
    const tight = isList && context.item && before!.type.name === 'paragraph' && /^(?:[-*+]|1[.)]) +\S/.test(text)
    out += `${tight ? '\n' : '\n\n'}${text}`
  })
  return out
}

const same = (schema: Schema) => (node: Node, passage: Node) => node.type.schema === schema && node.eq(passage)

// The document as Markdown. `source` is the text it was read from: each passage still the same keeps its own words, so
// an edit changes only what it touched, and with no edit this is `source` itself.
export function writeMarkdown(doc: Node, source = ''): string {
  const text = source.replace(/\r\n?/g, '\n')
  const schema = doc.type.schema
  const passages = text.trim() ? readPassages(text) : []
  const known = passages.flatMap((passage, index) => passage.nodes.map((node, part) => ({ index, part, node: schema.nodeFromJSON(node) })))

  // Empty lines at either end aren't written.
  const all: Node[] = []
  doc.forEach((child) => all.push(child))
  while (all.length > 0 && isEmpty(all.at(-1)!)) all.pop()
  while (all.length > 0 && isEmpty(all[0]!)) all.shift()
  const children = all.flatMap((node, index) => (isEmpty(node) ? [] : [{ node, emptyBefore: emptyRun(all, index) }]))

  const matches = new Map(
    shared(
      children.map((child) => child.node),
      known.map((one) => one.node),
      same(schema),
    ),
  )
  // A passage read as several blocks (a list mixing tasks and bullets) stands only while all of them do.
  const kept = new Map<number, number>()
  children.forEach((_, index) => {
    const one = known[matches.get(index) ?? -1]
    if (!one || one.part !== 0 || passages[one.index]!.start === -1) return
    const whole = passages[one.index]!.nodes.every((__, part) => {
      const next = known[matches.get(index + part) ?? -1]
      return next?.index === one.index && next.part === part && (part === 0 || children[index + part]!.emptyBefore === 0)
    })
    if (whole) kept.set(index, one.index)
  })
  const definitions = passages.flatMap((passage, index) => (passage.definition ? [index] : []))
  const keptPassages = new Set(kept.values())
  // A link like [text][1] needs its definition, so without one of them every passage is written anew.
  if (!definitions.every((index) => keptPassages.has(index))) kept.clear()
  if (kept.size === passages.length && kept.size > 0) {
    const nodes = [...kept.values()].reduce((sum, index) => sum + passages[index]!.nodes.length, 0)
    const spaced = [...kept].every(([child, index]) => index === 0 || children[child]!.emptyBefore === passages[index]!.emptyBefore)
    if (nodes === children.length && spaced) return source
  }

  const context: Context = { strict: definitions.length > 0 && kept.size > 0 }
  let out = ''
  let before: { passage?: number; marker?: string } = {}
  for (let index = 0; index < children.length;) {
    const { node, emptyBefore } = children[index]!
    let passage = kept.get(index)
    const beside = passage !== undefined && before.passage === passage - 1
    let written = passage === undefined ? '' : text.slice(passages[passage]!.start, passages[passage]!.end)
    const isList = lists.includes(node.type.name)
    // Two lists with one marker would read as one list, so the second gets another.
    if (passage !== undefined && !beside && isList && passages[passage]!.nodes.length === 1 && markerOf(written) === before.marker)
      passage = undefined
    const following = kept.get(index + 1)
    const nextMarker = following === undefined ? undefined : markerOf(text.slice(passages[following]!.start, passages[following]!.end))
    if (passage === undefined) written = writeBlock(node, context, pickMarker(node, [before.marker, nextMarker]))
    if (index > 0) {
      const gap = beside ? text.slice(passages[passage! - 1]!.end, passages[passage!]!.start) : ''
      if (beside && passage !== undefined && emptyBefore === passages[passage]!.emptyBefore && /^(?:\s|&nbsp;)+$/.test(gap)) out += gap
      // Empty lines after a list would read as part of it.
      else if (before.marker) out += '\n\n&nbsp;'.repeat(emptyBefore) + '\n\n'
      else out += '\n\n'.repeat(emptyBefore + 1)
    }
    out += written
    const last = passage === undefined ? node : children[index + passages[passage]!.nodes.length - 1]!.node
    before = { passage, marker: lists.includes(last.type.name) ? markerOf(written) : undefined }
    index += passage === undefined ? 1 : passages[passage]!.nodes.length
  }
  return out
}

function emptyRun(nodes: Node[], index: number) {
  let count = 0
  while (index - count > 0 && isEmpty(nodes[index - count - 1]!)) count++
  return count
}
