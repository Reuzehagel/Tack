import { today } from './day'

const elapsed = new Intl.RelativeTimeFormat('en', { style: 'narrow' })
const byDay = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' })

const HOUR = 60 * 60
const DAY = 24 * HOUR

const steps: [Intl.RelativeTimeFormatUnit, number][] = [
  ['week', 7],
  ['month', 30],
  ['year', 365],
]

// A YYYY-MM-DD day parses as UTC, so a clock change between the two can't shift the count.
const calendarDays = (from: Date, to: Date) => (Date.parse(today(to)) - Date.parse(today(from))) / (DAY * 1000)

// "just now", "2m ago", "3h ago", "yesterday", "2mo ago": the largest unit that fits.
// From 24 hours on it counts days on this device's calendar, so "yesterday" is never the day before it.
export function timeAgo(iso: string, now = Date.now()) {
  const date = new Date(iso)
  const seconds = (now - date.getTime()) / 1000
  if (seconds < 60) return 'just now'
  if (seconds < HOUR) return elapsed.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < DAY) return elapsed.format(-Math.floor(seconds / HOUR), 'hour')
  // At least 1: the 25-hour day when clocks go back holds times 24 hours apart.
  const days = Math.max(1, calendarDays(date, new Date(now)))
  const step = steps.findLast(([, size]) => days >= size)
  return step ? elapsed.format(-Math.floor(days / step[1]), step[0]) : byDay.format(-days, 'day')
}
