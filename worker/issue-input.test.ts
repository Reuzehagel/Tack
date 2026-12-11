import { expect, test } from 'vitest'
import { parseIssuePatch, parseNewIssue, parseNewLabel } from './issue-input'

test('a new issue needs a title, status and priority, and fills the rest', () => {
  expect(parseNewIssue({ title: '  Fix it  ', status: 'todo', priority: 'high' })).toEqual({
    ok: true,
    value: { title: 'Fix it', description: '', status: 'todo', priority: 'high', assigneeId: null },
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
