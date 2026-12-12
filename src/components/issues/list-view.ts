import { type Issue, type Priority, isCompleted } from '@/data/issues'
import type { ViewOptions } from '@/data/view'
import { today } from '@/design-system/day'
import { UNASSIGNED, statusOptions } from './options'

export const priorityOrder: Priority[] = ['urgent', 'high', 'medium', 'low', 'none']
const priorityRank = (priority: Priority) => priorityOrder.indexOf(priority)

// Whether an open issue is due today ('today') or was due before ('overdue'); null when it isn't, or is finished.
export function dueState(issue: Pick<Issue, 'dueDate' | 'status'>, day = today()) {
  if (issue.dueDate === null || isCompleted(issue) || issue.dueDate > day) return null
  return issue.dueDate === day ? 'today' : 'overdue'
}

// Filters are OR within a field and AND across fields; an empty field doesn't filter.
// day: today, on this device's calendar.
export function visible(issues: Issue[], view: Pick<ViewOptions, 'filters' | 'showCompleted'>, day = today()) {
  const { priority, assignee, labels, due } = view.filters
  return issues.filter(
    (issue) =>
      (view.showCompleted || !isCompleted(issue)) &&
      (priority.length === 0 || priority.includes(issue.priority)) &&
      (assignee.length === 0 || assignee.includes(issue.assigneeId ?? UNASSIGNED)) &&
      (labels.length === 0 || issue.labels.some((label) => labels.includes(label))) &&
      (due.length === 0 || due.some((when) => (when === 'today' ? issue.dueDate === day : dueState(issue, day) === 'overdue'))),
  )
}

export function ordered(issues: Issue[], ordering: ViewOptions['ordering']) {
  return [...issues].sort((a, b) => {
    if (ordering === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || b.number - a.number
    if (ordering === 'created') return b.createdAt.localeCompare(a.createdAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

// The board's columns run in workflow order, left to right; the list's groups put what's nearest done first.
export const byColumn = (issues: Issue[]) => statusOptions.flatMap(({ value }) => issues.filter((issue) => issue.status === value))
