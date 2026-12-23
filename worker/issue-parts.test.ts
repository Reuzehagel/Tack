import { expect, test } from 'vitest'
import { type Part, heldParts, mergeParts, partsToSend } from './issue-parts'

type Row = { number: number; title: string }
const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ number: index + 1, title: `Issue ${index + 1}` }))
const all = (parts: Part<Row>[]) => parts.flatMap((part) => part.issues)

test('a tab that holds nothing gets every issue, in order', () => {
  const issues = rows(250)
  expect(all(mergeParts([], partsToSend(issues, heldParts([]))))).toEqual(issues)
})

test('nothing changed sends no issues, and one change sends only its part', () => {
  const issues = rows(250)
  const held = mergeParts([], partsToSend(issues, 'none'))
  expect(partsToSend(issues, heldParts(held)).every((part) => part.issues === undefined)).toBe(true)

  const edited = issues.map((issue) => (issue.number === 150 ? { ...issue, title: 'Edited' } : issue))
  const sent = partsToSend(edited, heldParts(held))
  expect(sent.filter((part) => part.issues).map((part) => part.id)).toEqual([1])
  const merged = mergeParts(held, sent)
  expect(all(merged)).toEqual(edited)
  // The issues that didn't change are the same objects, so nothing redraws for them.
  expect(merged[0]).toBe(held[0])
})

test('an issue added or deleted, and a part emptied, leave exactly the server’s issues', () => {
  const held = mergeParts([], partsToSend(rows(250), 'none'))
  const next = [...rows(250).filter((issue) => issue.number < 200 && issue.number !== 5), { number: 301, title: 'New' }]
  expect(all(mergeParts(held, partsToSend(next, heldParts(held))))).toEqual(next)
})

test('too many parts for a header asks for everything', () => {
  const many = Array.from({ length: 2000 }, (_, id) => ({ id, version: '12345-abcdefghij', issues: [] }))
  expect(heldParts(many)).toBe('none')
})
