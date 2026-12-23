import { expect, test } from 'vitest'
import { fitText } from './fit-text'

test.each([
  ['with room, the edit stands', 'abc', 'abXc', 3, 4, 'abXc', 3],
  ['typing into a full text is refused, wherever the caret is', 'abcd', 'aXbcd', 2, 4, 'abcd', 1],
  ['the same letter as the next one is refused too', 'aaaa', 'aaaaa', 2, 4, 'aaaa', 1],
  ['a paste is cut to the room left, and the end stays', 'ab🎉', 'a123b🎉', 4, 5, 'a12b🎉', 3],
  ['a paste over selected text gets its room', 'abcd', 'a1234d', 5, 4, 'a12d', 3],
  ['an emoji that doesn’t fit whole is left out', 'abc', 'abc👩‍🚀', 8, 5, 'abc', 3],
])('%s', (_, before, after, caret, max, text, end) => {
  expect(fitText(before, after, caret, max)).toEqual({ text, caret: end })
})
