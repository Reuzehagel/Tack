import { expect, test } from 'vitest'
import type { Document } from '@/data/documents'
import { type DocumentView, countBy, shown } from './document-view'

const doc = (id: number, title: string, day: number, by: string | null = null, content = ''): Document => ({
  id,
  title,
  content,
  icon: null,
  color: null,
  authorId: 'ada',
  lastEditedBy: by,
  createdAt: `2026-12-${String(31 - day).padStart(2, '0')}T00:00:00.000Z`,
  updatedAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`,
})

// Updated on days 3, 1, 2 and created in reverse (2, 3, 1 newest first); document 2 was last saved by Grace; 1 and 3
// are linked.
const documents = [doc(1, 'beta', 3), doc(2, 'Alpha', 1, 'grace', 'the beta plan'), doc(3, 'gamma', 2)]
const linked = new Set([1, 3])
const all: DocumentView = { query: '', ordering: 'updated', editors: [], linked: [] }
const ids = (view: Partial<DocumentView>) => shown(documents, { ...all, ...view }, linked).map(({ document }) => document.id)

test('orders by last updated, created, or title in any case', () => {
  expect(ids({})).toEqual([1, 3, 2])
  expect(ids({ ordering: 'created' })).toEqual([2, 3, 1])
  expect(ids({ ordering: 'title' })).toEqual([2, 1, 3])
})

test('filters by who saved it last (the author when nobody is recorded) and by being linked', () => {
  expect(ids({ editors: ['grace'] })).toEqual([2])
  expect(ids({ editors: ['ada'], linked: ['linked'] })).toEqual([1, 3])
  expect(ids({ linked: ['unlinked'] })).toEqual([2])
  expect(ids({ linked: ['linked', 'unlinked'] })).toEqual([1, 3, 2])
})

test('a search lists title matches first, then text matches with their words, inside the filters', () => {
  expect(shown(documents, { ...all, query: 'BETA' }, linked)).toEqual([
    { document: documents[0] },
    { document: documents[1], detail: 'the beta plan' },
  ])
  expect(ids({ query: 'beta', linked: ['linked'] })).toEqual([1])
})

test('a value’s count leaves its own field’s filter out and keeps the search and the other field', () => {
  expect(countBy(documents, { ...all, editors: ['grace'] }, linked, 'editors')).toEqual(
    new Map([
      ['ada', 2],
      ['grace', 1],
    ]),
  )
  expect(countBy(documents, { ...all, editors: ['grace'] }, linked, 'linked')).toEqual(new Map([['unlinked', 1]]))
})
