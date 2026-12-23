// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest'
import { focusBeside, focusNewPage, focusTitleNext } from './page-focus'

const at = () => document.activeElement?.id
const focus = (id: string) => document.getElementById(id)!.focus()

beforeEach(() => {
  // jsdom has no layout, so nothing is hidden.
  Element.prototype.checkVisibility = () => true
  document.title = 'Inbox · Tack'
  document.body.innerHTML = `
    <nav><a id="nav" href="/inbox">Inbox</a></nav>
    <main>
      <h1 id="title" tabindex="-1">Inbox</h1>
      <ul>
        <li data-row><a id="a" href="/a">A</a><button id="archive-a">Archive</button></li>
        <li data-row><a id="b" href="/b">B</a><button id="archive-b">Archive</button></li>
      </ul>
      <textarea id="field" aria-label="Title">Untitled</textarea>
    </main>`
})

const leave = (id: string) => focusBeside(document.getElementById(id)!.closest('li')!, '[data-row]')

test('a row leaving with focus in it hands it to the next row, the last one to the one before', () => {
  focus('archive-a')
  leave('a')
  expect(at()).toBe('b')
  leave('b')
  expect(at()).toBe('a')
})

test('the only row leaves focus on the page title, and a row without focus moves nothing', () => {
  focus('field')
  leave('a')
  expect(at()).toBe('field')
  document.getElementById('b')!.closest('li')!.remove()
  focus('a')
  leave('a')
  expect(at()).toBe('title')
})

test('a new page takes focus lost with the old one or left in a nav', () => {
  expect(focusNewPage()).toBe('')
  expect(at()).toBe('title')
  focus('nav')
  expect(focusNewPage()).toBe('')
  expect(at()).toBe('title')
})

test('focus the new page kept stays, and the page name comes back to be announced', () => {
  focus('a')
  expect(focusNewPage()).toBe('Inbox')
  expect(at()).toBe('a')
})

test('a new document opens with its title selected, once', () => {
  focusTitleNext()
  focusNewPage()
  const field = document.getElementById('field') as HTMLTextAreaElement
  expect([at(), field.selectionStart, field.selectionEnd]).toEqual(['field', 0, 8])
  field.blur()
  focusNewPage()
  expect(at()).toBe('title')
})
