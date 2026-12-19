import { useSyncExternalStore } from 'react'
import type { Document } from '@/data/documents'
import { searchDocuments } from './search-documents'

export type Ordering = 'updated' | 'created' | 'title'
export type Linked = 'linked' | 'unlinked'
export type FilterField = 'editors' | 'linked'
// What the Documents page shows: its search text, its ordering, and the filters, each empty while it's off.
export type DocumentView = { query: string; ordering: Ordering; editors: string[]; linked: Linked[] }

// Who saved a document last; the author when no editor was recorded.
export const editorOf = (document: Document) => document.lastEditedBy ?? document.authorId

export const filterCount = (view: DocumentView) => view.editors.length + view.linked.length

const ordered = (documents: Document[], ordering: Ordering) =>
  [...documents].sort((a, b) =>
    ordering === 'title'
      ? a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) || a.id - b.id
      : ordering === 'created'
        ? b.createdAt.localeCompare(a.createdAt)
        : b.updatedAt.localeCompare(a.updatedAt),
  )

// The documents the view lets through, in its ordering, each with the words its text matched when the title didn't.
// Filters are OR within a field and AND across them, as on the issue list. A search lists titles holding the text
// first, then texts, as ⌘K does. linkedIds: the documents some issue links.
export function shown(documents: Document[], view: DocumentView, linkedIds: ReadonlySet<number>) {
  const passing = documents.filter(
    (document) =>
      (view.editors.length === 0 || view.editors.includes(editorOf(document))) &&
      (view.linked.length === 0 || view.linked.includes(linkedIds.has(document.id) ? 'linked' : 'unlinked')),
  )
  const list = ordered(passing, view.ordering)
  return view.query.trim() ? searchDocuments(list, view.query, Infinity) : list.map((document) => ({ document }))
}

// How many documents hold each of a field's values, among those the search and the other field let through: the
// counts beside a filter's values.
export function countBy(documents: Document[], view: DocumentView, linkedIds: ReadonlySet<number>, field: FilterField) {
  const counts = new Map<string, number>()
  for (const { document } of shown(documents, { ...view, [field]: [] }, linkedIds)) {
    const value = field === 'editors' ? editorOf(document) : linkedIds.has(document.id) ? 'linked' : 'unlinked'
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

// shortcut: kept in memory, so the view survives opening a document and coming back but not a reload; store it like
// src/data/view.ts once someone wants their ordering remembered.
let view: DocumentView = { query: '', ordering: 'updated', editors: [], linked: [] }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useDocumentView = () => useSyncExternalStore(subscribe, () => view)

export function setDocumentView(patch: Partial<DocumentView>) {
  view = { ...view, ...patch }
  listeners.forEach((listener) => listener())
}
