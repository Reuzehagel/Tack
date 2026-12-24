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

// The largest unit that fits and how many, or null under a minute.
// From 24 hours on it counts days on this device's calendar, so "yesterday" is never the day before it.
function age(iso: string, now: number): [number, Intl.RelativeTimeFormatUnit] | null {
  const date = new Date(iso)
  const seconds = (now - date.getTime()) / 1000
  if (seconds < 60) return null
  if (seconds < HOUR) return [Math.floor(seconds / 60), 'minute']
  if (seconds < DAY) return [Math.floor(seconds / HOUR), 'hour']
  // At least 1: the 25-hour day when clocks go back holds times 24 hours apart.
  const days = Math.max(1, calendarDays(date, new Date(now)))
  const step = steps.findLast(([, size]) => days >= size)
  return step ? [Math.floor(days / step[1]), step[0]] : [days, 'day']
}

// "just now", "2m ago", "3h ago", "yesterday", "2mo ago".
export function timeAgo(iso: string, now = Date.now()) {
  const found = age(iso, now)
  if (!found) return 'just now'
  const [count, unit] = found
  return (unit === 'day' ? byDay : elapsed).format(-count, unit)
}

// "now", "2m", "3h", "1d", "2mo", for a narrow list's time column.
export function shortTimeAgo(iso: string, now = Date.now()) {
  const found = age(iso, now)
  return found ? elapsed.format(-found[0], found[1]).replace(' ago', '') : 'now'
}
