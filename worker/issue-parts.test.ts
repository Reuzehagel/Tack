import { expect, test } from 'vitest'
import { type Part, heldParts, mergeParts, partsToSend } from './issue-parts'

type Row = { number: number; title: string }
const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ number: index + 1, title: `Issue ${index + 1}` }))
const all = (parts: Part<Row>[]) => parts.flatMap((part) => part.issues)
const versions = (...stale: number[]) => stale.map((lacks, id) => ({ id, version: `v${lacks}`, stale: lacks }))

test('a tab that holds nothing gets every issue, in order', () => {
  expect(all(mergeParts([], partsToSend(versions(1, 1, 1), rows(250))))).toEqual(rows(250))
})

test('a part the tab holds comes without issues and keeps its objects; a stale one replaces it', () => {
  const held = mergeParts([], partsToSend(versions(1, 1, 1), rows(250)))
  expect(partsToSend(versions(0, 0, 0), []).every((part) => part.issues === undefined)).toBe(true)

  const edited = rows(250).map((issue) => (issue.number === 150 ? { ...issue, title: 'Edited' } : issue))
  const sent = partsToSend(versions(0, 1, 0), edited)
  expect(sent.filter((part) => part.issues).map((part) => part.id)).toEqual([1])
  const merged = mergeParts(held, sent)
  expect(all(merged)).toEqual(edited)
  // The issues that didn't change are the same objects, so nothing redraws for them.
  expect(merged[0]!.issues).toBe(held[0]!.issues)
})

test('a part whose issues are all gone empties', () => {
  const held = mergeParts([], partsToSend(versions(1, 1), rows(150)))
  expect(all(mergeParts(held, partsToSend(versions(0, 1), [])))).toEqual(rows(99))
})

test('too many parts for a header asks for everything', () => {
  const many = Array.from({ length: 2000 }, (_, id) => ({ id, version: '12345-abcdefghij', issues: [] }))
  expect(heldParts(many)).toBe('none')
})
