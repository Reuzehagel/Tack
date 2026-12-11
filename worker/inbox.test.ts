import { expect, test } from 'vitest'
import { mentionedIds, parseInboxUpdate } from './inbox'

const users = [
  { id: 'ada', name: 'Ada Lovelace' },
  { id: 'grace', name: 'Grace Hopper' },
  { id: 'short', name: 'Ada' },
]

test('a mention is @ and a full name, in any case, as its own word', () => {
  expect(mentionedIds('@Grace Hopper can you look?', users)).toEqual(['grace'])
  expect(mentionedIds('cc @grace hopper, @ADA LOVELACE.', users)).toEqual(['grace', 'ada'])
  expect(mentionedIds('Thanks @Grace Hoppers', users)).toEqual([])
  expect(mentionedIds('mail grace@Grace Hopper', users)).toEqual([])
  expect(mentionedIds('Grace Hopper, no at sign', users)).toEqual([])
})

test('the longest name wins, and each person counts once', () => {
  expect(mentionedIds('@Ada Lovelace and @Ada Lovelace again', users)).toEqual(['ada'])
  expect(mentionedIds('@Ada, then @Ada Lovelace', users)).toEqual(['short', 'ada'])
})

test('names with regex characters match literally', () => {
  expect(mentionedIds('@J. (Doe)', [{ id: 'j', name: 'J. (Doe)' }])).toEqual(['j'])
  expect(mentionedIds('@Jx (Doe)', [{ id: 'j', name: 'J. (Doe)' }])).toEqual([])
})

test('an inbox update names issues and whether they are read', () => {
  expect(parseInboxUpdate({ issues: [3, 1, 3], read: true })).toEqual({ ok: true, value: { issues: [3, 1], read: true } })
  expect(parseInboxUpdate({ issues: [], read: true })).toMatchObject({ ok: false })
  expect(parseInboxUpdate({ issues: [1.5], read: true })).toMatchObject({ ok: false })
  expect(parseInboxUpdate({ issues: [1], read: 'yes' })).toMatchObject({ ok: false })
  expect(parseInboxUpdate({ issues: Array.from({ length: 501 }, (_, i) => i + 1), read: false })).toMatchObject({ ok: false })
})
