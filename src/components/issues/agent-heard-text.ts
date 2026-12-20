import { timeAgo } from '@/design-system/time-ago'

// Past this an agent at work reads as quiet: it measures contact with Tack, not life (TCK-147).
const QUIET_AFTER_MS = 15 * 60 * 1000

const units: [Intl.NumberFormatOptions['unit'], number][] = [
  ['minute', 60],
  ['hour', 60 * 60],
  ['day', 60 * 60 * 24],
]

// "active 3m ago" while the agent was heard from lately, else "quiet for 1h"; null without a time.
export function heardText(heardAt: string | null | undefined, now = Date.now()) {
  if (!heardAt) return null
  const seconds = (now - new Date(heardAt).getTime()) / 1000
  if (seconds * 1000 < QUIET_AFTER_MS) return { quiet: false, text: `active ${timeAgo(heardAt, now)}` }
  const [unit, size] = units.findLast(([, size]) => seconds >= size)!
  return {
    quiet: true,
    text: `quiet for ${new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'narrow' }).format(Math.floor(seconds / size))}`,
  }
}
