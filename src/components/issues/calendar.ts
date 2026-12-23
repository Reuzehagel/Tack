import type { Issue } from '@/data/issues'
import { fromToday, today } from '@/design-system/day'

// A month is written YYYY-MM, the start of its days' YYYY-MM-DD.
export const thisMonth = (now = new Date()) => today(now).slice(0, 7)

const firstOf = (month: string) => {
  const [year, number] = month.split('-').map(Number)
  return new Date(year!, number! - 1, 1)
}

export const stepMonth = (month: string, by: number) => {
  const first = firstOf(month)
  return thisMonth(new Date(first.getFullYear(), first.getMonth() + by, 1))
}

// The days a month's grid shows: whole weeks, Monday to Sunday, from the one holding the 1st to the one holding the
// last day.
export function monthDays(month: string) {
  const first = firstOf(month)
  const before = (first.getDay() + 6) % 7
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return Array.from({ length: Math.ceil((before + length) / 7) * 7 }, (_, index) => fromToday(index - before, first))
}

export const byDueDate = <T extends Pick<Issue, 'dueDate'>>(issues: T[]) =>
  [...issues].sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))

// The issues a drop on `day` changes: not the ones already due then.
export const toRedate = <T extends Pick<Issue, 'dueDate'>>(moving: T[], day: string) => moving.filter((issue) => issue.dueDate !== day)

const monthName = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' })
const fullDay = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' })

// "December 2026"
export const monthLabel = (month: string) => monthName.format(firstOf(month))

// "Thursday, December 24"
export function fullDayLabel(day: string) {
  const [year, month, date] = day.split('-').map(Number)
  return fullDay.format(new Date(year!, month! - 1, date))
}
