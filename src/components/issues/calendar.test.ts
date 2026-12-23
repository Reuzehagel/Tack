import { expect, test } from 'vitest'
import { byDueDate, fullDayLabel, monthDays, monthLabel, stepMonth, thisMonth, toRedate } from './calendar'

const ends = (month: string) => {
  const days = monthDays(month)
  return [days[0], days.at(-1), days.length]
}

test('this month is the local calendar’s, late on its last day too', () => {
  expect(thisMonth(new Date(2026, 11, 31, 23, 30))).toBe('2026-12')
})

test('stepping crosses the year both ways', () => {
  expect(stepMonth('2026-12', 1)).toBe('2027-01')
  expect(stepMonth('2027-01', -1)).toBe('2026-12')
  expect(stepMonth('2026-06', 1)).toBe('2026-07')
})

test('the grid runs in whole weeks from Monday, into the months around it', () => {
  expect(ends('2026-12')).toEqual(['2026-11-30', '2027-01-03', 35])
  expect(ends('2027-01')).toEqual(['2026-12-28', '2027-01-31', 35])
  // The 1st is a Sunday: six weeks.
  expect(ends('2026-11')).toEqual(['2026-10-26', '2026-12-06', 42])
  // February 2027 starts on a Monday and ends on a Sunday: exactly four.
  expect(ends('2027-02')).toEqual(['2027-02-01', '2027-02-28', 28])
  expect(monthDays('2028-02')).toContain('2028-02-29')
})

test('every day shows once, through the clock changes', () => {
  for (const month of ['2026-03', '2026-04', '2026-10', '2026-11']) {
    const days = monthDays(month)
    expect(new Set(days).size).toBe(days.length)
    expect([...days].sort()).toEqual(days)
  }
})

test('labels name the month and the day', () => {
  expect(monthLabel('2027-01')).toBe('January 2027')
  expect(fullDayLabel('2026-12-24')).toBe('Thursday, December 24')
})

test('issues sort by due date, keeping their order within a day', () => {
  const issues = [
    { number: 1, dueDate: '2027-01-01' },
    { number: 2, dueDate: '2026-12-31' },
    { number: 3, dueDate: '2027-01-01' },
  ]
  expect(byDueDate(issues).map((issue) => issue.number)).toEqual([2, 1, 3])
})

test('a drop leaves out the issues already due that day', () => {
  const [here, elsewhere, undated] = [{ dueDate: '2026-12-24' }, { dueDate: '2026-12-25' }, { dueDate: null }]
  expect(toRedate([here], '2026-12-24')).toEqual([])
  expect(toRedate([here, elsewhere, undated], '2026-12-24')).toEqual([elsewhere, undated])
})
