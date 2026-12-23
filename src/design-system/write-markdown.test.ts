// @vitest-environment jsdom
import { getSchema } from '@tiptap/react'
import CodeBlock from '@tiptap/extension-code-block'
import type { Node } from '@tiptap/pm/model'
import type { JSONContent } from '@tiptap/react'
import { describe, expect, test } from 'vitest'
import { parseMarkdown } from './markdown'
import { richTextNodes } from './rich-text-nodes'
import { writeMarkdown } from './write-markdown'

const schema = getSchema([...richTextNodes, CodeBlock])
const read = (markdown: string) => {
  const doc = schema.nodeFromJSON(parseMarkdown(markdown))
  doc.check()
  return doc
}
const doc = (...content: JSONContent[]) => schema.nodeFromJSON({ type: 'doc', content })
const line = (text: string): JSONContent => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined })

// What the editor once lost or rewrote when someone only clicked in and out (TCK-229).
const texts = {
  'a table': 'Results\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nUse <Dialog> now',
  'only a table': '| a | b |\n|:-:|--:|\n| `x|y` | 2 <br> 3 |\n| 1 | 2 | 3 |',
  'a tag alone': '<Dialog>',
  HTML: 'Press <kbd>K</kbd>\n\n<details>\n<summary>More</summary>\n\nHidden **text**\n\n</details>\n\n<div align="center">\n<img src="x.png">\n</div>\n\n<!-- note -->',
  escapes: '1\\. x\n\n\\# text\n\n\\- not a list',
  footnotes: 'A claim[^1].\n\n[^1]: The note.\n[^2]: https://example.com',
  'link definitions': 'See [the docs][1] and [1].\n\n[1]: https://example.com "Docs"\n[1]: https://example.org',
  'other bullets': '* one\n* two\n   * three\n\n+ four\n\n1) five\n2) six',
  'a fence holding a fence': '````md\n```js\nx\n```\n````',
  'code names': 'Array<string> and snake_case and a & b &amp; &copy; 2 * 3',
  'mixed tasks': '- [ ] a\n- [x] b\n  - c\n- d\n- [ ]\n\n3. [ ] e',
  'odd spacing': '\n\nTitle\n===\n\n\n\n\nnext  \nline\n\n&nbsp;\n\n    indented code\n\n***\nend\n\n',
  'windows line ends': 'a\r\nb\r\n\r\n- c\r\n- d',
}

describe('unedited text', () => {
  for (const [name, text] of Object.entries(texts)) test(name, () => expect(writeMarkdown(read(text), text)).toBe(text))
})

describe('an edit at the end leaves the rest as it was', () => {
  for (const [name, text] of Object.entries(texts)) {
    test(name, () => {
      const before = read(text)
      const after = before.copy(before.content.addToEnd(schema.nodeFromJSON(line('Added.'))))
      expect(writeMarkdown(after, text)).toBe(`${text.replace(/\r\n/g, '\n').trimEnd().replace(/^\n+/, '')}\n\nAdded.`)
    })
  }
})

describe('written anew, every passage still reads the same', () => {
  for (const [name, text] of Object.entries(texts)) test(name, () => expect(read(writeMarkdown(read(text))).toString()).toBe(read(text).toString()))
})

test('what the editor has no block for shows as text', () => {
  expect(read('Use <Dialog> now').textContent).toBe('Use <Dialog> now')
  expect(read('<details>\n<summary>More</summary>').textContent).toBe('<details><summary>More</summary>')
  expect(read('A[^1]\n\n[^1]: note').textContent).toBe('A[^1][^1]: note')
  // A row longer than the header keeps its last cells.
  expect(read('| a |\n| - |\n| 1 | 2 |').textContent).toContain('2')
})

test('text typed literally is text after a reload (TCK-283)', () => {
  const typed = [
    '# channel',
    '+ one',
    '- one',
    '---',
    '===',
    '1. one',
    '1) one',
    '> quote',
    '    four spaces',
    '\ttab',
    '```',
    '~~~',
    '| a | b |',
    '[ ] box',
    '*not bold*',
    '_not_ this',
    'snake_case_name',
    'a `tick',
    '~~gone~~',
    '[text](url)',
    '![alt](url)',
    '<u>under</u>',
    '<br>',
    '<https://x.y>',
    'https://example.com',
    'www.example.com',
    'a@b.co',
    '&amp;',
    '&#35;',
    'back\\slash \\* end\\',
    '[a]: http://b',
    '[^1]: note',
    'a * b * c',
    '#',
    '-',
    '1.',
  ]
  for (const text of typed) {
    for (const place of [
      doc(line(text)),
      doc(line('before'), line(text), line('after')),
      doc({ type: 'bulletList', content: [{ type: 'listItem', content: [line(text)] }] }),
    ]) {
      expect(read(writeMarkdown(place)).toString(), writeMarkdown(place)).toBe(place.toString())
    }
    const cell = (type: string, value: string) => ({ type, content: [line(value)] })
    const table = doc({
      type: 'table',
      content: [
        { type: 'tableRow', content: [cell('tableHeader', 'h'), cell('tableHeader', text.trim())] },
        { type: 'tableRow', content: [cell('tableCell', text.trim()), cell('tableCell', '')] },
      ],
    })
    expect(read(writeMarkdown(table)).toString()).toBe(table.toString())
    const heading = doc({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: text.trim() }] })
    expect(read(writeMarkdown(heading)).toString()).toBe(heading.toString())
  }
})

test('plain words get no backslashes, so an agent’s edit still finds them', () => {
  for (const text of ['Array<string> and snake_case', 'a & b, 2 * 3', 'see [1] and #4 (ok)', 'https://example.com/a_b_c']) {
    expect(writeMarkdown(doc(line(text.startsWith('http') ? `at ${text.slice(8)}` : text)))).toBe(
      text.startsWith('http') ? `at ${text.slice(8)}` : text,
    )
  }
})

test('a code block inside a numbered item, and one holding a fence, stay whole', () => {
  const code = { type: 'codeBlock', content: [{ type: 'text', text: 'a\n```\n\n  b' }] }
  const list = doc({
    type: 'orderedList',
    attrs: { start: 9 },
    content: [1, 2].map(() => ({ type: 'listItem', content: [line('step'), code, line('then')] })),
  })
  expect(read(writeMarkdown(list)).toString()).toBe(list.toString())
})

test('a pasted table’s merged cells keep their text', () => {
  const cell = (text: string, attrs = {}) => ({ type: 'tableCell', attrs, content: [line(text), line('x')] })
  const table = doc({
    type: 'table',
    content: [
      { type: 'tableRow', content: [cell('a', { colspan: 2 }), cell('b', { rowspan: 2 })] },
      { type: 'tableRow', content: [cell('c'), cell('d')] },
    ],
  })
  expect(writeMarkdown(table)).toBe('| a<br>x |  | b<br>x |\n| --- | --- | --- |\n| c<br>x | d<br>x |  |')
})

test('an image still uploading isn’t written', () => {
  expect(
    writeMarkdown(
      doc({
        type: 'paragraph',
        content: [
          { type: 'text', text: 'a' },
          { type: 'image', attrs: { src: 'blob:http://x/1' } },
        ],
      }),
    ),
  ).toBe('a')
})

// Documents built at random from a fixed seed: whatever the editor holds, writing it and reading it back keeps every
// word, and a second trip changes nothing.
test('any document reads back with all its words', () => {
  let seed = 7
  const random = (below: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return Math.floor((seed / 0x7fffffff) * below) % below
  }
  const pick = <T>(from: T[]) => from[random(from.length)]!
  const words = [
    'a',
    'bold',
    '*',
    '_',
    '**',
    '`',
    '# ',
    '- ',
    '1. ',
    ' ',
    '  ',
    '[x]',
    '(y)',
    '<b>',
    '&lt;',
    '|',
    '\\',
    '~',
    'snake_case',
    '!',
    '>',
    '"',
    '.',
    'https://x.y',
    '=',
    '\u00a0',
    'é',
    '😀',
  ]
  const marks = [
    [],
    [],
    [],
    ['bold'],
    ['italic'],
    ['strike'],
    ['underline'],
    ['code'],
    ['bold', 'italic'],
    ['bold', 'code'],
    ['link'],
    ['link', 'bold'],
    ['link', 'code'],
  ]
  const inline = (): JSONContent[] =>
    Array.from({ length: random(5) }, () => {
      if (random(8) === 0) return { type: 'hardBreak' }
      if (random(12) === 0) return { type: 'image', attrs: { src: '/api/uploads/1', alt: pick(['', 'a [b]', 'x']) } }
      return {
        type: 'text',
        text: Array.from({ length: 1 + random(4) }, () => pick(words)).join(''),
        marks: pick(marks).map((type) => (type === 'link' ? { type, attrs: { href: pick(['https://x.y', '/a (b)', 'mailto:a@b.co']) } } : { type })),
      }
    })
  const list = (depth: number): JSONContent => {
    const [type, item] = pick([
      ['bulletList', 'listItem'],
      ['orderedList', 'listItem'],
      ['taskList', 'taskItem'],
    ])
    return {
      type,
      ...(type === 'orderedList' && { attrs: { start: pick([1, 1, 9]) } }),
      content: Array.from({ length: 1 + random(3) }, () => ({
        type: item,
        ...(item === 'taskItem' && { attrs: { checked: random(2) === 0 } }),
        content: [{ type: 'paragraph', content: inline() }, ...(random(2) ? blocks(depth - 1, random(3)) : [])],
      })),
    }
  }
  const blocks = (depth: number, count: number): JSONContent[] =>
    Array.from({ length: count }, () => {
      const kind = random(depth > 0 ? 9 : 5)
      if (kind < 2) return { type: 'paragraph', content: inline() }
      if (kind === 2) return { type: 'heading', attrs: { level: 1 + random(6) }, content: inline() }
      if (kind === 3) return { type: 'horizontalRule' }
      if (kind === 4)
        return {
          type: 'codeBlock',
          attrs: { language: pick([null, 'ts']) },
          content: random(4) ? [{ type: 'text', text: pick(['x', '```\ny', 'a\n\n    b\n', '- c']) }] : undefined,
        }
      if (kind === 5) return { type: 'blockquote', content: blocks(depth - 1, 1 + random(2)) }
      if (kind === 6) {
        const width = 1 + random(3)
        const row = (type: string) => ({
          type: 'tableRow',
          content: Array.from({ length: width }, () => ({ type, content: [{ type: 'paragraph', content: inline() }] })),
        })
        return { type: 'table', content: [row('tableHeader'), ...Array.from({ length: random(3) }, () => row('tableCell'))] }
      }
      return list(depth)
    })
  const letters = (node: Node) => node.textBetween(0, node.content.size, '', '').replace(/\s/g, '')

  for (let round = 0; round < 200; round++) {
    const from = doc(...blocks(2, 1 + random(4)))
    const written = writeMarkdown(from)
    const back = read(written)
    expect(letters(back), `${from}\n---\n${written}`).toBe(letters(from))
    expect(writeMarkdown(back, written), written).toBe(written)
    expect(read(writeMarkdown(back)).toJSON(), written).toEqual(back.toJSON())

    // One block changed, beside others that keep their own text.
    const children = back.toJSON().content as JSONContent[]
    const edited = doc(...children.toSpliced(random(children.length), random(2), ...blocks(2, 1 + random(2))))
    const saved = writeMarkdown(edited, written)
    expect(letters(read(saved)), `${edited}\n---\n${written}\n---\n${saved}`).toBe(letters(edited))
  }
})
