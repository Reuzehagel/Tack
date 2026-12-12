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

const WEEK = 7 * 24 * 60 * 60 * 1000

type Shown = Pick<ViewOptions, 'filters' | 'completed' | 'showSubIssues'>

// Filters are OR within a field and AND across fields; an empty field doesn't filter.
// day: today, on this device's calendar; now: the time, for the past week of completed issues.
export function visible(issues: Issue[], view: Shown, day = today(), now = Date.now()) {
  const { status, priority, assignee, labels, project, due } = view.filters
  return issues.filter(
    (issue) =>
      // completedAt is null for a moment after a move to done, until the save returns it: that's just now.
      (!isCompleted(issue) ||
        view.completed === 'all' ||
        (view.completed === 'week' && (issue.completedAt === null || now - Date.parse(issue.completedAt) <= WEEK))) &&
      (view.showSubIssues || issue.parentNumber === null) &&
      (status.length === 0 || status.includes(issue.status)) &&
      (priority.length === 0 || priority.includes(issue.priority)) &&
      (assignee.length === 0 || assignee.includes(issue.assigneeId ?? UNASSIGNED)) &&
      (labels.length === 0 || issue.labels.some((label) => labels.includes(label))) &&
      (project.length === 0 || project.includes(issue.projectId)) &&
      (due.length === 0 || due.some((when) => (when === 'today' ? issue.dueDate === day : dueState(issue, day) === 'overdue'))),
  )
}

// How many issues the list would show for each of a field's values, picked alone, with the other fields' filters
// still on: the counts beside a filter's values. values: an issue's values in that field (its labels, say).
export function countBy<V>(issues: Issue[], view: Shown, field: keyof ViewOptions['filters'], values: (issue: Issue) => V[]) {
  const counts = new Map<V, number>()
  for (const issue of visible(issues, { ...view, filters: { ...view.filters, [field]: [] } })) {
    for (const value of values(issue)) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return counts
}

// Splits each group into subgroups, which add their own defaults to the group's for a new issue made in them.
export function nest<G extends { id: string; issues: Issue[]; defaults: object }>(outer: G[], split: (issues: Issue[]) => G[]) {
  return outer.map((group) => ({
    ...group,
    subgroups: split(group.issues).map((sub) => ({ ...sub, id: `${group.id}/${sub.id}`, defaults: { ...group.defaults, ...sub.defaults } })),
  }))
}

export function ordered(issues: Issue[], ordering: ViewOptions['ordering']) {
  return [...issues].sort((a, b) => {
    if (ordering === 'manual') return a.sortOrder - b.sortOrder || b.number - a.number
    if (ordering === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || b.number - a.number
    if (ordering === 'created') return b.createdAt.localeCompare(a.createdAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

// The board's columns run in workflow order, left to right; the list's groups put what's nearest done first.
export const byColumn = (issues: Issue[]) => statusOptions.flatMap(({ value }) => issues.filter((issue) => issue.status === value))
