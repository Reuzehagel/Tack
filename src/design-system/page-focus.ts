// Where keyboard focus goes when what held it leaves the screen: without this it falls to <body>, so the next Tab starts
// over and a screen reader says nothing.

const pageTitle = () => document.querySelector<HTMLElement>('main h1')

// To the page's title, which reads it out; the next Tab goes on from there.
export const focusPage = () => pageTitle()?.focus({ preventScroll: true })

// Call it as a row holding focus is about to leave its list: focus goes to the link of the next row (or, from the last,
// the one before), else to the page's title. `rows` is the selector of every row it may go to.
export function focusBeside(row: Element, rows: string) {
  if (!row.contains(document.activeElement)) return
  const all = [...document.querySelectorAll(rows)]
  const at = all.indexOf(row)
  const link = (all[at + 1] ?? all[at - 1])?.querySelector('a')
  if (link) link.focus()
  else focusPage()
}

// The next page opens with its title ready to type over, as a new document's does.
let titleNext = false
export const focusTitleNext = () => {
  titleNext = true
}

// After a page change: focus that went with the old page, or is still in a nav, goes to the new page's title. Focus the
// new page took or kept (a field, a row beside the issue it opened) stays, and the page's name comes back to be announced.
export function focusNewPage() {
  if (titleNext) {
    titleNext = false
    const title = document.querySelector<HTMLTextAreaElement>('main textarea[aria-label=Title]')
    title?.focus()
    title?.select()
  }
  const active = document.activeElement
  const kept = active?.closest('main, dialog, [role=dialog]') && active.checkVisibility()
  if (kept) return document.title.replace(/ · Tack$/, '')
  focusPage()
  return ''
}
