import { type Issue, isCompleted } from '@/data/issues'
import { fromToday } from '@/design-system/day'
import { ordered } from './list-view'

// Open issues due today, tomorrow and later this week, which ends on Sunday, soonest first; only the groups that hold
// any. Tomorrow keeps its group on a Sunday, when it's already next week.
export function upcoming(issues: Issue[], now = new Date()) {
  const [today, tomorrow] = [fromToday(0, now), fromToday(1, now)]
  const sunday = fromToday((7 - now.getDay()) % 7, now)
  const open = ordered(
    issues.filter((issue) => !isCompleted(issue)),
    'due',
  )
  const due = (holds: (day: string) => boolean) => open.filter(({ dueDate }) => dueDate !== null && holds(dueDate))
  return [
    { id: 'today', label: 'Today', issues: due((day) => day === today) },
    { id: 'tomorrow', label: 'Tomorrow', issues: due((day) => day === tomorrow) },
    { id: 'week', label: 'This week', issues: due((day) => day > tomorrow && day <= sunday) },
  ].filter((group) => group.issues.length > 0)
}
