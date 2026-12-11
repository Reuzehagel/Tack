import { expect, test } from 'vitest'
import { timeAgo } from './time-ago'

const now = Date.parse('2026-12-11T12:00:00Z')
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString()

test('picks the largest unit that fits', () => {
  expect(timeAgo(ago(20), now)).toBe('just now')
  expect(timeAgo(ago(120), now)).toBe('2m ago')
  expect(timeAgo(ago(3 * 3600), now)).toBe('3h ago')
  expect(timeAgo(ago(86400 + 60), now)).toBe('yesterday')
  expect(timeAgo(ago(70 * 86400), now)).toBe('2mo ago')
})

test('a time slightly ahead of the clock reads as just now', () => {
  expect(timeAgo(ago(-5), now)).toBe('just now')
})
