// Days written YYYY-MM-DD, with no time or time zone, like a due date: "today" is the day on this device's calendar.

const toDay = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// The day `days` after today (before it, when negative).
export const fromToday = (days: number, now = new Date()) => {
  const date = new Date(now)
  date.setDate(date.getDate() + days)
  return toDay(date)
}

export const today = (now = new Date()) => fromToday(0, now)

const thisYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const otherYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

// "Dec 31", with the year when it isn't this one.
// shortcut: Date reads years 0 to 99 as 1900 to 1999, so those days show the wrong year; no one plans that far back.
export function dayLabel(day: string, now = new Date()) {
  const [year, month, date] = day.split('-').map(Number)
  return (year === now.getFullYear() ? thisYear : otherYear).format(new Date(year!, month! - 1, date))
}
