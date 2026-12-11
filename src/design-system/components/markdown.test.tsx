import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { markdownText } from '../markdown'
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

test('highlights the given texts, longest first, in any case', () => {
  const out = html('Hi @ada lovelace and @Ada', ['@Ada', '@Ada Lovelace'])
  expect(out).toContain('<span class="font-medium text-fg-accent">@ada lovelace</span>')
  expect(out).toContain('<span class="font-medium text-fg-accent">@Ada</span>')
})

test('a preview is the words on one line', () => {
  expect(markdownText('# Title\n\n**Bold** move\nnext\n\n- one\n- two')).toBe('Title Bold move next one two')
})
