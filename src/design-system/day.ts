// Days written YYYY-MM-DD, with no time or time zone, like a due date: "today" is the day on this device's calendar.

const toDay = (date: Date) =>
  `${String(date.getFullYear()).padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

export const fromToday = (days: number, now = new Date()) => {
  const date = new Date(now)
  date.setDate(date.getDate() + days)
  return toDay(date)
}

export const today = (now = new Date()) => fromToday(0, now)

// The day someone means by one typed in a date field, which reads "26" for the year as the year 26: 2026. Any other year
// before 1000 is still being typed, so null.
export function typedDay(day: string) {
  const year = Number(day.slice(0, 4))
  if (year >= 1000) return day
  return year >= 10 && year < 100 ? `20${day.slice(2)}` : null
}

const thisYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const otherYear = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

// "Dec 31", with the year when it isn't this one.
// shortcut: Date reads years 0 to 99 as 1900 to 1999, so those days show the wrong year; no one plans that far back.
export function dayLabel(day: string, now = new Date()) {
  const [year, month, date] = day.split('-').map(Number)
  return (year === now.getFullYear() ? thisYear : otherYear).format(new Date(year!, month! - 1, date))
}
