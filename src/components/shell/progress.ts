import type { Issue, Status } from '@/data/issues'

// Issues that count toward neither the done nor the total. Emptied, a canceled issue counts as one still to do.
const leftOut: Status[] = ['canceled']

// How much of a project is done, or null when it has no issues that count. The percentage is whole, and reads 0 only
// with nothing done and 100 only with everything done.
export function projectProgress(issues: Pick<Issue, 'status'>[]) {
  const counted = issues.filter((issue) => !leftOut.includes(issue.status))
  const total = counted.length
  if (total === 0) return null
  const done = counted.filter((issue) => issue.status === 'done').length
  const rounded = Math.round((done / total) * 100)
  const percent = done === 0 || done === total ? rounded : Math.min(99, Math.max(1, rounded))
  return { done, total, percent }
}
