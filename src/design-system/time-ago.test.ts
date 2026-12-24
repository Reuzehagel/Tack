import { expect, test } from 'vitest'
import { shortTimeAgo, timeAgo } from './time-ago'

// Local times: which day is yesterday depends on this device's calendar.
const now = new Date(2026, 11, 23, 12).getTime()
const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString()
const at = (month: number, day: number, hour = 12, minute = 0) => new Date(2026, month - 1, day, hour, minute).toISOString()

test('picks the largest unit that fits', () => {
  expect(timeAgo(ago(20), now)).toBe('just now')
  expect(timeAgo(ago(120), now)).toBe('2m ago')
  expect(timeAgo(ago(3 * 3600), now)).toBe('3h ago')
  expect(timeAgo(at(12, 22, 11), now)).toBe('yesterday')
  expect(timeAgo(at(10, 14), now)).toBe('2mo ago')
})

test('days are calendar days, not 24-hour spans', () => {
  expect(timeAgo(at(12, 22, 0), now)).toBe('yesterday')
  expect(timeAgo(at(12, 21, 23, 59), now)).toBe('2d ago')
  expect(timeAgo(at(12, 21, 16, 56), now)).toBe('2d ago')
})

test('longer spans are counted, not named: 13 days ago can be two calendar weeks back', () => {
  expect(timeAgo(at(12, 10), now)).toBe('1w ago')
  expect(timeAgo(at(10, 25), now)).toBe('1mo ago')
})

test('a time slightly ahead of the clock reads as just now', () => {
  expect(timeAgo(ago(-5), now)).toBe('just now')
})

test('the short form is the count and unit alone', () => {
  const times = [ago(20), ago(120), ago(3 * 3600), at(12, 22, 11), at(12, 10), at(10, 14)]
  expect(times.map((time) => shortTimeAgo(time, now))).toEqual(['now', '2m', '3h', '1d', '1w', '2mo'])
})
