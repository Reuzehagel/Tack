const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' })

const steps: [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60],
  ['hour', 60 * 60],
  ['day', 60 * 60 * 24],
  ['week', 60 * 60 * 24 * 7],
  ['month', 60 * 60 * 24 * 30],
  ['year', 60 * 60 * 24 * 365],
]

// "just now", "2m ago", "3h ago", "yesterday", "2mo ago": the largest unit that fits.
export function timeAgo(iso: string, now = Date.now()) {
  const seconds = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return 'just now'
  const [unit, size] = steps.findLast(([, size]) => seconds >= size)!
  return relative.format(-Math.floor(seconds / size), unit)
}
