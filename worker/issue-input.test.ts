import { expect, test } from 'vitest'
import { parseComment, parseIssuePatch, parseNewComment, parseNewIssue, parseNewLabel, parseReaction } from './issue-input'

test('a new issue needs a title, status and priority, and fills the rest', () => {
  expect(parseNewIssue({ title: '  Fix it  ', status: 'todo', priority: 'high' })).toEqual({
    ok: true,
    value: { title: 'Fix it', description: '', status: 'todo', priority: 'high', assigneeId: null, parentNumber: null },
  })
  expect(parseNewIssue({ title: 'Fix it', status: 'todo' })).toMatchObject({ ok: false })
})

test('rejects values the database would refuse', () => {
  expect(parseNewIssue({ title: '   ', status: 'todo', priority: 'high' })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ status: 'archived' })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ priority: 3 })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ assigneeId: 42 })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ title: 'x'.repeat(201) })).toMatchObject({ ok: false })
})

test('labels replace the whole set: trimmed, without repeats', () => {
  expect(parseIssuePatch({ labels: [' Bug', 'Bug', 'Design'] })).toEqual({ ok: true, value: { labels: ['Bug', 'Design'] } })
  expect(parseIssuePatch({ labels: [] })).toEqual({ ok: true, value: { labels: [] } })
  expect(parseIssuePatch({ labels: 'Bug' })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ labels: [''] })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ labels: ['x'.repeat(41)] })).toMatchObject({ ok: false })
})

test('linked documents replace the whole set: ids, without repeats', () => {
  expect(parseIssuePatch({ documents: [2, 1, 2] })).toEqual({ ok: true, value: { documents: [2, 1] } })
  expect(parseIssuePatch({ documents: [] })).toEqual({ ok: true, value: { documents: [] } })
  expect(parseIssuePatch({ documents: ['1'] })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ documents: [0] })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ documents: [1.5] })).toMatchObject({ ok: false })
  expect(parseIssuePatch({ documents: Array.from({ length: 21 }, (_, i) => i + 1) })).toMatchObject({ ok: false })
})

test('a new label needs a name; its color is optional but must be known', () => {
  expect(parseNewLabel({ name: ' Docs ' })).toEqual({ ok: true, value: { name: 'Docs', color: undefined } })
  expect(parseNewLabel({ name: 'Docs', color: 'pink' })).toMatchObject({ ok: false })
  expect(parseNewLabel({ name: '  ' })).toMatchObject({ ok: false })
})

test('a patch keeps only known fields and needs at least one', () => {
  expect(parseIssuePatch({ assigneeId: null, number: 99 })).toEqual({ ok: true, value: { assigneeId: null } })
  expect(parseIssuePatch({ number: 99 })).toMatchObject({ ok: false })
  expect(parseIssuePatch(null)).toMatchObject({ ok: false })
  expect(parseIssuePatch(['status'])).toMatchObject({ ok: false })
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
