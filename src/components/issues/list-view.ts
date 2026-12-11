import type { Issue, Priority } from '@/data/issues'
import type { ViewOptions } from '@/data/view'
import { UNASSIGNED } from './options'

export const priorityOrder: Priority[] = ['urgent', 'high', 'medium', 'low', 'none']
const priorityRank = (priority: Priority) => priorityOrder.indexOf(priority)

// Filters are OR within a field and AND across fields; an empty field doesn't filter.
export function visible(issues: Issue[], view: Pick<ViewOptions, 'filters' | 'showCompleted'>) {
  const { priority, assignee, labels } = view.filters
  return issues.filter(
    (issue) =>
      (view.showCompleted || (issue.status !== 'done' && issue.status !== 'canceled')) &&
      (priority.length === 0 || priority.includes(issue.priority)) &&
      (assignee.length === 0 || assignee.includes(issue.assigneeId ?? UNASSIGNED)) &&
      (labels.length === 0 || issue.labels.some((label) => labels.includes(label))),
  )
}

export function ordered(issues: Issue[], ordering: ViewOptions['ordering']) {
  return [...issues].sort((a, b) => {
    if (ordering === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || b.number - a.number
    if (ordering === 'created') return b.createdAt.localeCompare(a.createdAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}
