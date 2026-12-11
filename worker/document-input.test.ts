import { expect, test } from 'vitest'
import { parseDocumentPatch, parseNewDocument } from './document-input'

test('a new document needs nothing and starts untitled', () => {
  expect(parseNewDocument(undefined)).toEqual({ ok: true, value: { title: 'Untitled', content: '', icon: null, color: null } })
  expect(parseNewDocument({ title: '  Roadmap ' })).toMatchObject({ ok: true, value: { title: 'Roadmap' } })
})

test('rejects values the database would refuse', () => {
  expect(parseNewDocument({ title: '   ' })).toMatchObject({ ok: false })
  expect(parseDocumentPatch({ content: 42 })).toMatchObject({ ok: false })
  expect(parseDocumentPatch({ title: 'x'.repeat(201) })).toMatchObject({ ok: false })
  expect(parseDocumentPatch({ content: 'x'.repeat(100_001) })).toMatchObject({ ok: false })
  expect(parseDocumentPatch({ icon: '<script>' })).toMatchObject({ ok: false })
  expect(parseDocumentPatch({ color: 'pink' })).toMatchObject({ ok: false })
})

test('icon and color can be set or cleared', () => {
  expect(parseDocumentPatch({ icon: 'rocket-launch', color: 'blue' })).toEqual({ ok: true, value: { icon: 'rocket-launch', color: 'blue' } })
  expect(parseDocumentPatch({ icon: null, color: null })).toEqual({ ok: true, value: { icon: null, color: null } })
})

test('a patch keeps only known fields and needs at least one', () => {
  expect(parseDocumentPatch({ content: '', authorId: 'alan' })).toEqual({ ok: true, value: { content: '' } })
  expect(parseDocumentPatch({ authorId: 'alan' })).toMatchObject({ ok: false })
  expect(parseDocumentPatch(['title'])).toMatchObject({ ok: false })
})
