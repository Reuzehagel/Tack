import { expect, test } from 'vitest'
import { dayLabel, fromToday, today } from './day'

const now = new Date(2026, 11, 31, 23, 30)

test('today is the local calendar day, and fromToday steps across months and years', () => {
  expect(today(now)).toBe('2026-12-31')
  expect(fromToday(1, now)).toBe('2027-01-01')
  expect(fromToday(-31, now)).toBe('2026-11-30')
})

test('dayLabel shows the year only when it is not this one', () => {
  expect(dayLabel('2026-03-01', now)).toBe('Mar 1')
  expect(dayLabel('2027-01-01', now)).toBe('Jan 1, 2027')
})
