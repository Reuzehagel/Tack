import { expect, test } from 'vitest'
import { inverse, parseRelation, relationRow, relationTypes, relationsOf } from './relations'

test('every relation reads back the same from its issue, and inverted from the other one', () => {
  for (const type of relationTypes) {
    const row = relationRow(3, type, 7)
    expect(relationsOf([row], 3)).toEqual([{ type, number: 7 }])
    expect(relationsOf([row], 7)).toEqual([{ type: inverse[type], number: 3 }])
    expect(relationsOf([relationRow(7, inverse[type], 3)], 3)).toEqual([{ type, number: 7 }])
  }
  expect(relationsOf([relationRow(3, 'blocked-by', 7)], 7)).toEqual([{ type: 'blocks', number: 3 }])
  expect(relationsOf([relationRow(3, 'duplicate-of', 7)], 7)).toEqual([{ type: 'duplicated-by', number: 3 }])
  expect(relationsOf([relationRow(3, 'related', 7)], 7)).toEqual([{ type: 'related', number: 3 }])
  expect(relationsOf([relationRow(3, 'blocks', 7)], 5)).toEqual([])
})

test('a blocked-by relation is stored as the other issue blocking this one', () => {
  expect(relationRow(3, 'blocked-by', 7)).toEqual({ issueNumber: 7, relatedNumber: 3, kind: 'blocks' })
})

test('a relation body names one of the types', () => {
  expect(parseRelation({ type: 'blocked-by' })).toEqual({ ok: true, value: 'blocked-by' })
  expect(parseRelation({ type: 'parent' }).ok).toBe(false)
  expect(parseRelation(null).ok).toBe(false)
})
