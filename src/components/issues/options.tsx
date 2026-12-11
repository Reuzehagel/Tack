import { UserCircleIcon } from '@heroicons/react/16/solid'
import Avatar from '@/design-system/components/avatar'
import { type Priority, type Status, people } from '@/data/issues'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

export const statusLabels: Record<Status, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  'in-progress': 'In progress',
  done: 'Done',
  canceled: 'Canceled',
}

export const priorityLabels: Record<Priority, string> = {
  none: 'No priority',
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

// Number keys pick an option in the row pickers, in list order: status from 1, priority from 0 (none).
export const statusOptions = (['backlog', 'todo', 'in-progress', 'done', 'canceled'] as const).map((status, index) => ({
  value: status,
  label: statusLabels[status],
  icon: <StatusIcon status={status} />,
  shortcut: String(index + 1),
}))

export const priorityOptions = (['none', 'urgent', 'high', 'medium', 'low'] as const).map((priority, index) => ({
  value: priority,
  label: priorityLabels[priority],
  icon: <PriorityIcon priority={priority} />,
  shortcut: String(index),
}))

// shortcut: label colors are fixed here until labels live in D1 with a color column.
const labelColors: Record<string, string> = {
  Bug: 'bg-label-red',
  Design: 'bg-label-orange',
  Feature: 'bg-label-purple',
  Infra: 'bg-label-blue',
}
export const labelColor = (label: string) => labelColors[label] ?? 'bg-label-gray'

export const UNASSIGNED = 'unassigned'

export const assigneeOptions = [
  { value: UNASSIGNED, label: 'Unassigned', icon: <UserCircleIcon className="text-fg-subtle" /> },
  ...people.map((person) => ({ value: person.id, label: person.name, icon: <Avatar name={person.name} size="sm" /> })),
]
