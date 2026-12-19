import { expect, test } from 'vitest'
import { argText } from './prompt.ts'

test('the name is the words that are not flags', () => {
  expect(argText(['Link Bot', '--remote'])).toBe('Link Bot')
  expect(argText(['Link', 'Bot'])).toBe('Link Bot')
  expect(argText(['--self-hosted'])).toBe('')
})
