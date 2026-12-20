import { expect, test } from 'vitest'
import { checkDuration } from './check-states'

test('a check’s duration in seconds, minutes and hours, until now while running, and none without a start or an end', () => {
  const at = (seconds: number) => new Date(Date.UTC(2026, 11, 19, 10) + seconds * 1000).toISOString()
  expect(checkDuration(at(0), at(42))).toBe('42s')
  expect(checkDuration(at(0), at(185))).toBe('3m 5s')
  expect(checkDuration(at(0), at(4320))).toBe('1h 12m')
  expect(checkDuration(at(0), null)).toBeUndefined()
  expect(checkDuration(null, at(5))).toBeUndefined()
  expect(checkDuration(at(0), null, Date.parse(at(75)))).toBe('1m 15s')
})
