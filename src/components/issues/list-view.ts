import { type Issue, type Priority, type Project, isCompleted } from '@/data/issues'
import { type FilterField, type ViewOptions, noFilters } from '@/data/view'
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

type Shown = Pick<ViewOptions, 'filters' | 'excluded' | 'completed' | 'showSubIssues'>

export type FilterValue = ViewOptions['filters'][FilterField][number]

// The values an issue holds in a filter field, which its filter matches and its counts count. Overdue is open and past
// due; today is due today, whatever its status.
export function filterValues(issue: Issue, field: FilterField, day = today()): FilterValue[] {
  if (field === 'status') return [issue.status]
  if (field === 'priority') return [issue.priority]
  if (field === 'assignee') return [issue.assigneeId ?? UNASSIGNED]
  if (field === 'labels') return issue.labels
  if (field === 'project') return [issue.projectId]
  return [...(dueState(issue, day) === 'overdue' ? (['overdue'] as const) : []), ...(issue.dueDate === day ? (['today'] as const) : [])]
}

const holds = (issue: Issue, field: FilterField, filters: ViewOptions['filters'], day: string) =>
  filterValues(issue, field, day).some((value) => (filters[field] as FilterValue[]).includes(value))

const fields = Object.keys(noFilters) as FilterField[]

// Filters are OR within a field and AND across fields; an empty field doesn't filter. A field in `excluded` turns
// around: it hides the issues holding any of its values (an issue with no labels passes "Labels is not Bug").
// day: today, on this device's calendar; now: the time, for the past week of completed issues.
export function visible(issues: Issue[], view: Shown, day = today(), now = Date.now()) {
  const active = fields.filter((field) => view.filters[field].length > 0)
  return issues.filter(
    (issue) =>
      // completedAt is null for a moment after a move to done, until the save returns it: that's just now.
      (!isCompleted(issue) ||
        view.completed === 'all' ||
        (view.completed === 'week' && (issue.completedAt === null || now - Date.parse(issue.completedAt) <= WEEK))) &&
      (view.showSubIssues || issue.parentNumber === null) &&
      active.every((field) => holds(issue, field, view.filters, day) !== view.excluded.includes(field)),
  )
}

// How many issues hold each of a field's values, among those the other fields' filters let through: the counts beside
// a filter's values.
export function countBy(issues: Issue[], view: Shown, field: FilterField, day = today(), now = Date.now()) {
  const counts = new Map<FilterValue, number>()
  for (const issue of visible(issues, { ...view, filters: { ...view.filters, [field]: [] } }, day, now)) {
    for (const value of filterValues(issue, field, day)) counts.set(value, (counts.get(value) ?? 0) + 1)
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

// The projects grouping by project shows: an archived one only while the list shows its issues, as empty it would
// only take drops.
export const groupedProjects = (projects: Project[], issues: Issue[]) =>
  projects.filter((project) => !project.archived || issues.some((issue) => issue.projectId === project.id))

export function ordered(issues: Issue[], ordering: ViewOptions['ordering']) {
  return [...issues].sort((a, b) => {
    if (ordering === 'manual') return a.sortOrder - b.sortOrder || b.number - a.number
    if (ordering === 'priority') return priorityRank(a.priority) - priorityRank(b.priority) || b.number - a.number
    // Soonest first and no due date last, then by priority, as the issues due the same day compete for it.
    if (ordering === 'due')
      return (
        (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99') ||
        priorityRank(a.priority) - priorityRank(b.priority) ||
        b.number - a.number
      )
    if (ordering === 'created') return b.createdAt.localeCompare(a.createdAt)
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

// The board's columns run in workflow order, left to right; the list's groups put what's nearest done first.
export const byColumn = (issues: Issue[]) => statusOptions.flatMap(({ value }) => issues.filter((issue) => issue.status === value))
