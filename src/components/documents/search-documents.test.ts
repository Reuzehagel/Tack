import { expect, test } from 'vitest'
import type { Document } from '@/data/documents'
import { documentSearchLimit, searchDocuments } from './search-documents'

const doc = (id: number, title: string, content = ''): Document => ({
  id,
  title,
  content,
  icon: null,
  color: null,
  authorId: 'ada',
  lastEditedBy: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
})

const ids = (found: ReturnType<typeof searchDocuments>) => found.map(({ document }) => document.id)

test('titles holding the text come first, then texts, each with the words they matched', () => {
  const documents = [doc(1, 'Roadmap', 'Ship the *release* notes in March.'), doc(2, 'Release notes'), doc(3, 'Onboarding')]
  expect(ids(searchDocuments(documents, 'RELEASE'))).toEqual([2, 1])
  expect(searchDocuments(documents, 'release notes')).toEqual([
    { document: documents[1] },
    { document: documents[0], detail: 'Ship the release notes in March.' },
  ])
})

test('an empty query finds nothing, a link address is not text, and results stop at the limit', () => {
  expect(searchDocuments([doc(1, 'Guide')], ' ')).toEqual([])
  expect(searchDocuments([doc(1, 'Guide', '[docs](https://example.com/secret)')], 'secret')).toEqual([])
  const many = Array.from({ length: 9 }, (_, i) => doc(i, `Plan ${i}`))
  expect(searchDocuments(many, 'plan')).toHaveLength(documentSearchLimit)
})
