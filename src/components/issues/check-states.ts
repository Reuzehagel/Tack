import { CheckCircleIcon, ClockIcon, XCircleIcon } from '@heroicons/react/16/solid'

// A check's state as a word, an icon and its color, for a pull request's signal, its checks summary, bar and each check's row.
export const checkStates = {
  failing: { label: 'Failing', Icon: XCircleIcon, color: 'text-fg-danger' },
  passing: { label: 'Passing', Icon: CheckCircleIcon, color: 'text-fg-success' },
  running: { label: 'Running', Icon: ClockIcon, color: 'text-fg-warning' },
}

// How long a finished check ran: "42s", "3m 5s", "1h 12m". Undefined without both times.
export function checkDuration(startedAt: string | null, completedAt: string | null) {
  if (!startedAt || !completedAt) return undefined
  const seconds = Math.max(0, Math.round((Date.parse(completedAt) - Date.parse(startedAt)) / 1000))
  if (Number.isNaN(seconds)) return undefined
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}
