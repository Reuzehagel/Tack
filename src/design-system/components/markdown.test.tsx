import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { linkAddress, markdownText, parseMarkdown } from '../markdown'
import Markdown from './markdown'

const html = (markdown: string, highlight?: string[]) => renderToStaticMarkup(<Markdown highlight={highlight}>{markdown}</Markdown>)

test('renders blocks and marks, and a newline as a line break', () => {
  const out = html('**bold** and `code`\nnext\n\n- one\n- [x] done')
  expect(out).toContain('<strong>bold</strong>')
  expect(out).toContain('<code>code</code>')
  expect(out).toContain('<br/>')
  expect(out).toContain('<ul><li>')
  expect(out).toContain('data-checked="true"')
})

test('links only to web, mail and in-app addresses; HTML stays text', () => {
  expect(html('[docs](https://example.com)')).toContain('href="https://example.com"')
  expect(html('[bad](javascript:alert(1))')).not.toContain('href')
  const raw = html('<img src=x onerror=alert(1)>')
  expect(raw).not.toContain('<img')
  expect(raw).toContain('&lt;img')
})

test('colors a code block in its fence language, or a guess, and its code stays text', () => {
  const ts = html('```ts\nconst answer: number = 42\n```')
  expect(ts).toContain('<span class="hljs-keyword">const</span>')
  expect(ts).toContain('<span class="hljs-number">42</span>')
  // No language: highlight.js guesses, and still colors it.
  expect(html('```\nfunction add(a, b) { return a + b }\n```')).toContain('class="hljs-')
  // Code that looks like HTML is shown, never run.
  const markup = html('```html\n<script>alert(1)</script>\n```')
  expect(markup).not.toContain('<script>')
  expect(markup).toContain('&lt;')
  expect(markup).toContain('class="hljs-name">script</span>')
})

test('shows uploaded images; an image from elsewhere is a link, an unsafe one its alt text', () => {
  const uploaded = html('See ![the bug](/api/uploads/0b7c2f4e-1d2a-4c3b-9e8f-112233445566) here')
  // In a button that opens it full size, so it's reachable from the keyboard.
  expect(uploaded).toMatch(
    /See <button [^>]*aria-label="Open the bug"[^>]*><img src="\/api\/uploads\/0b7c2f4e-1d2a-4c3b-9e8f-112233445566" alt="the bug"[^>]*\/><\/button> here/,
  )

  const elsewhere = html('![pixel](https://tracker.example/p.gif)')
  expect(elsewhere).not.toContain('<img')
  expect(elsewhere).toContain('<a href="https://tracker.example/p.gif" target="_blank" rel="noreferrer">pixel</a>')

  for (const src of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '/api/uploads/../session', '//evil.example/x.png']) {
    const out = html(`![alt](${src})`)
    expect(out).not.toContain('<img')
    expect(out).not.toContain('javascript:')
    expect(out).not.toContain('data:')
  }
})

test('an image alone on its line stays in a paragraph, where the editor can hold it', () => {
  const src = '/api/uploads/0b7c2f4e-1d2a-4c3b-9e8f-112233445566'
  const doc = parseMarkdown(`Reference:\n\n![shot](${src})\n\n> ![quoted](${src})`)
  expect(doc.content?.map((node) => [node.type, node.content?.map((child) => child.type)])).toEqual([
    ['paragraph', ['text']],
    ['paragraph', ['image']],
    ['blockquote', ['paragraph']],
  ])
  expect(doc.content?.[2]?.content?.[0]?.content?.[0]?.type).toBe('image')
})

test('highlights the given texts, longest first, in any case', () => {
  const out = html('Hi @ada lovelace and @Ada', ['@Ada', '@Ada Lovelace'])
  expect(out).toMatch(/<span [^>]*>@ada lovelace<\/span> and <span [^>]*>@Ada<\/span>/)
})

test('a preview is the words on one line', () => {
  expect(markdownText('# Title\n\n**Bold** move\nnext\n\n- one\n- two')).toBe('Title Bold move next one two')
})

test('shows tables, tags and footnotes instead of dropping them (TCK-229)', () => {
  const out = html('| a | b |\n|---|--:|\n| 1 | `x` |')
  expect(out).toContain('<th><p class="text-pretty">a</p></th>')
  expect(out).toContain('<td style="text-align:right"><p class="text-pretty"><code>x</code></p></td>')
  expect(html('<Dialog>')).toContain('&lt;Dialog&gt;')
  expect(html('A[^1]\n\n[^1]: note')).not.toContain('<a')
})

test('a typed link address becomes one that leads there, or none (TCK-280)', () => {
  const leads: [string, string | undefined][] = [
    ['example.com', 'https://example.com'],
    ['example.com:8080/x', 'https://example.com:8080/x'],
    ['/issues/tck-1', '/issues/tck-1'],
    ['a@b.co', 'mailto:a@b.co'],
    ['localhost:3000/x', 'http://localhost:3000/x'],
    ['HTTP://x.y', 'HTTP://x.y'],
    ['javascript:alert(1)', undefined],
    ['two words', undefined],
  ]
  for (const [typed, address] of leads) expect(linkAddress(typed)).toBe(address)
})
