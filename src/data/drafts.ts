import { useSyncExternalStore } from 'react'
import { clearDraft, readDraft, writeDraft } from '@/design-system/kept-drafts'
import { withoutLostUploads } from '@/design-system/uploading'
import { createListeners } from './store'

// Text typed and not sent, by what it's for (like "comment-12"), kept until the tab closes or its person signs out, so
// leaving the page, a reload or a session that ends doesn't lose it.
const { notify, subscribe } = createListeners()
const read = (key: string) => withoutLostUploads(readDraft<string>(key) ?? '')

export const useDraft = (key: string) => useSyncExternalStore(subscribe, () => read(key))

export function setDraft(key: string, text: string) {
  if (text) writeDraft(key, text)
  else clearDraft(key)
  notify()
}

// Takes out what was sent, and leaves and returns what was typed after it while it was on its way.
export function draftSent(key: string, sent: string) {
  const text = read(key)
  const left = text.startsWith(sent) ? text.slice(sent.length).trimStart() : text
  setDraft(key, left)
  return left
}
