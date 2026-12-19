import { expect, test } from 'vitest'
import { type Question, waitingOn, withoutAddress } from './questions'

const question = (id: number, issueNumber: number, blocking: boolean): Question => ({
  id,
  issueNumber,
  blocking,
  key: `TCK-${issueNumber}`,
  title: 'An issue',
  body: 'Which one?',
  createdAt: '2026-12-19T10:00:00.000Z',
  askedBy: 'alan',
  askedOf: 'ada',
  options: [],
  answer: null,
  withdrawnAt: null,
  withdrawnBy: null,
})

test('an issue waits on its blocking questions only, oldest first', () => {
  const open = [question(9, 5, true), question(8, 5, false), question(7, 6, true), question(6, 5, true)]
  expect(waitingOn(open, 5).map((one) => one.id)).toEqual([6, 9])
  expect(waitingOn(undefined, 5)).toEqual([])
})

test('a preview drops the opening mention of the person asked, and nothing else', () => {
  expect(withoutAddress('@Ada Lovelace, roll back or not?', 'Ada Lovelace')).toBe('roll back or not?')
  expect(withoutAddress('Roll back, @Ada Lovelace?', 'Ada Lovelace')).toBe('Roll back, @Ada Lovelace?')
})
