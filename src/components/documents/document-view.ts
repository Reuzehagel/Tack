import { useSyncExternalStore } from 'react'
import type { Document } from '@/data/documents'
import { createListeners } from '@/data/store'
import { searchDocuments } from './search-documents'

export type Ordering = 'updated' | 'created' | 'title'
export type Linked = 'linked' | 'unlinked'
export type FilterField = 'editors' | 'linked'
// What the Documents page shows: its search text, its ordering, and the filters, each empty while it's off.
export type DocumentView = { query: string; ordering: Ordering; editors: string[]; linked: Linked[] }

export const editorOf = (document: Document) => document.lastEditedBy ?? document.authorId

const valueOf: Record<FilterField, (document: Document, linkedIds: ReadonlySet<number>) => string> = {
  editors: editorOf,
  linked: (document, linkedIds) => (linkedIds.has(document.id) ? 'linked' : 'unlinked'),
}
const filterFields = Object.keys(valueOf) as FilterField[]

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
  const passing = documents.filter((document) =>
    filterFields.every((field) => {
      const picked: string[] = view[field]
      return picked.length === 0 || picked.includes(valueOf[field](document, linkedIds))
    }),
  )
  const list = ordered(passing, view.ordering)
  return view.query.trim() ? searchDocuments(list, view.query, Infinity) : list.map((document) => ({ document }))
}

// How many documents hold each of a field's values, among those the search and the other field let through: the
// counts beside a filter's values.
export function countBy(documents: Document[], view: DocumentView, linkedIds: ReadonlySet<number>, field: FilterField) {
  const counts = new Map<string, number>()
  for (const { document } of shown(documents, { ...view, [field]: [] }, linkedIds)) {
    const value = valueOf[field](document, linkedIds)
    counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

// shortcut: kept in memory, so the view survives opening a document and coming back but not a reload; store it like
// src/data/view.ts once someone wants their ordering remembered.
let view: DocumentView = { query: '', ordering: 'updated', editors: [], linked: [] }
const { notify, subscribe } = createListeners()

export const useDocumentView = () => useSyncExternalStore(subscribe, () => view)

export function setDocumentView(patch: Partial<DocumentView>) {
  view = { ...view, ...patch }
  notify()
}
