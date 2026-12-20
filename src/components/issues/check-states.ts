import { CheckCircleIcon, ClockIcon, XCircleIcon } from '@heroicons/react/16/solid'
import { useEffect, useState } from 'react'

// A check's state as a word, an icon and its color, for a pull request's signal, its Checks row, bar and each check's row.
export const checkStates = {
  failing: { label: 'Failing', Icon: XCircleIcon, color: 'text-fg-danger' },
  passing: { label: 'Passing', Icon: CheckCircleIcon, color: 'text-fg-success' },
  running: { label: 'Running', Icon: ClockIcon, color: 'text-fg-warning' },
}

// How long a check ran, or has been running until now: "42s", "3m 5s", "1h 12m". Undefined without a start, or without
// an end and no now.
export function checkDuration(startedAt: string | null, completedAt: string | null, now?: number) {
  const end = completedAt ? Date.parse(completedAt) : now
  if (!startedAt || end === undefined) return undefined
  const seconds = Math.max(0, Math.round((end - Date.parse(startedAt)) / 1000))
  if (Number.isNaN(seconds)) return undefined
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

// The time now, ticking each second while ticking is true: one clock for a list of running checks.
export function useNow(ticking: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}
