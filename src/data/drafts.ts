import { useSyncExternalStore } from 'react'
import { createListeners } from './store'

// Text typed and not sent, by what it's for (like "comment-12"), kept until the tab closes so leaving the page doesn't
// lose it.
const drafts = new Map<string, string>()
const { notify, subscribe } = createListeners()

export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => drafts.get(key) ?? '')

export function setDraft(key: string, text: string) {
  if (text) drafts.set(key, text)
  else drafts.delete(key)
  notify()
}

// Takes out what was sent, and leaves and returns what was typed after it while it was on its way.
export function draftSent(key: string, sent: string) {
  const text = drafts.get(key) ?? ''
  const left = text.startsWith(sent) ? text.slice(sent.length).trimStart() : text
  setDraft(key, left)
  return left
}
