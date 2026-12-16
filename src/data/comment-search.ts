import { useSyncExternalStore } from 'react'
import { api } from './api'

export type CommentMatch = { issueNumber: number; body: string }

// Comments holding ⌘K's search text, asked of the Worker once typing pauses: no store holds every comment. A store, not
// state in the shell, so a keystroke doesn't re-render the page; the last answer stays while the next loads, and search
// checks it against the current text.
let found: CommentMatch[] = []
let asked = ''
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

const commit = (matches: CommentMatch[]) => {
  found = matches
  listeners.forEach((listener) => listener())
}

export function searchComments(query: string) {
  const text = query.trim()
  asked = text
  clearTimeout(timer)
  if (!text) {
    if (found.length) commit([])
    return
  }
  timer = setTimeout(() => {
    api<CommentMatch[]>(`/api/comments?q=${encodeURIComponent(text)}`)
      .then((matches) => asked === text && commit(matches))
      // Issues and documents still show; comments are extra.
      .catch(() => {})
  }, 150)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useCommentMatches = () => useSyncExternalStore(subscribe, () => found)
