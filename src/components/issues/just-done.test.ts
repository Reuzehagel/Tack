import { expect, test } from 'vitest'
import { movedToDone } from './just-done'

test('an issue on screen that turns done plays its moment', () => {
  expect(movedToDone('in-progress', 'done')).toBe(true)
  expect(movedToDone('canceled', 'done')).toBe(true)
})

test('nothing plays for a row with none before it, an issue already done, or one undone', () => {
  expect(movedToDone(undefined, 'done')).toBe(false)
  expect(movedToDone('done', 'done')).toBe(false)
  expect(movedToDone('done', 'todo')).toBe(false)
  expect(movedToDone('todo', 'canceled')).toBe(false)
})
