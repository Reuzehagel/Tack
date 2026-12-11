import { expect, test } from 'vitest'
import { parseComment, parseNewComment, parseNewLabel, parseReaction } from './issue-input'

test('a new label needs a name; its color is optional but must be known', () => {
  expect(parseNewLabel({ name: ' Docs ' })).toEqual({ ok: true, value: { name: 'Docs', color: undefined } })
  expect(parseNewLabel({ name: 'Docs', color: 'pink' })).toMatchObject({ ok: false })
  expect(parseNewLabel({ name: '  ' })).toMatchObject({ ok: false })
})

test('a reply names the comment it answers', () => {
  expect(parseNewComment({ body: 'Yes' })).toEqual({ ok: true, value: { body: 'Yes', parentId: null } })
  expect(parseNewComment({ body: 'Yes', parentId: 14 })).toEqual({ ok: true, value: { body: 'Yes', parentId: 14 } })
  expect(parseNewComment({ body: 'Yes', parentId: '14' })).toMatchObject({ ok: false })
  expect(parseNewComment({ body: 'Yes', parentId: 0 })).toMatchObject({ ok: false })
  expect(parseNewComment({ body: ' ', parentId: 14 })).toMatchObject({ ok: false })
})

test('a reaction is one emoji', () => {
  expect(parseReaction({ emoji: '👍' })).toEqual({ ok: true, value: '👍' })
  expect(parseReaction({ emoji: '👍🏽' })).toMatchObject({ ok: true })
  expect(parseReaction({ emoji: '❤️' })).toMatchObject({ ok: true })
  expect(parseReaction({ emoji: '👨‍👩‍👧‍👦' })).toMatchObject({ ok: true })
  expect(parseReaction({ emoji: '🇳🇱' })).toMatchObject({ ok: true })
  expect(parseReaction({ emoji: 'ok' })).toMatchObject({ ok: false })
  expect(parseReaction({ emoji: '1' })).toMatchObject({ ok: false })
  expect(parseReaction({ emoji: '👍 ' })).toMatchObject({ ok: false })
  expect(parseReaction({ emoji: '' })).toMatchObject({ ok: false })
  expect(parseReaction({ emoji: '😀'.repeat(17) })).toMatchObject({ ok: false })
})

test('a comment needs visible text, at most 10000 characters, stored trimmed', () => {
  expect(parseComment({ body: '  Looks good \n' })).toEqual({ ok: true, value: 'Looks good' })
  expect(parseComment({ body: '😀'.repeat(10_000) })).toMatchObject({ ok: true })
  expect(parseComment({ body: '😀'.repeat(10_001) })).toMatchObject({ ok: false })
  expect(parseComment({ body: ' ​ ' })).toMatchObject({ ok: false })
  expect(parseComment({ body: 42 })).toMatchObject({ ok: false })
  expect(parseComment(null)).toMatchObject({ ok: false })
})
