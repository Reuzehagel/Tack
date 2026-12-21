import { FolderIcon, UserCircleIcon } from '@heroicons/react/16/solid'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import {
  type LabelColor,
  type Person,
  type Priority,
  type Project,
  type RelationType,
  type Status,
  useIssues,
  useLabels,
  usePeople,
} from '@/data/issues'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

// A status's, priority's, person's, label's or project's name and icon, wherever it's picked, filtered by or grouped by.

export const statusLabels: Record<Status, string> = {
  backlog: 'Backlog',
  todo: 'Todo',
  'in-progress': 'In progress',
  'in-review': 'In review',
  done: 'Done',
  canceled: 'Canceled',
}

// Statuses with a colored icon wash the start of their group band (or board column) in that color; gray ones stay plain.
export const statusTints: Partial<Record<Status, string>> = {
  'in-review': 'from-status-review/8',
  'in-progress': 'from-status-started/8',
  done: 'from-status-done/8',
}

export const priorityLabels: Record<Priority, string> = {
  none: 'No priority',
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export const statusOption = (status: Status) => ({ value: status, label: statusLabels[status], icon: <StatusIcon status={status} /> })
export const priorityOption = (priority: Priority) => ({
  value: priority,
  label: priorityLabels[priority],
  icon: <PriorityIcon priority={priority} />,
})

// Number keys pick an option in the row pickers, in list order: status from 1, priority from 0 (none).
export const statusOptions = (['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled'] as const).map((status, index) => ({
  ...statusOption(status),
  shortcut: String(index + 1),
}))

export const priorityOptions = (['none', 'urgent', 'high', 'medium', 'low'] as const).map((priority, index) => ({
  ...priorityOption(priority),
  shortcut: String(index),
}))

export const projectOption = (project: Project) => ({ value: project.id, label: project.name, icon: <FolderIcon aria-hidden="true" /> })

const labelDots: Record<LabelColor, string> = {
  red: 'bg-label-red',
  orange: 'bg-label-orange',
  green: 'bg-label-green',
  blue: 'bg-label-blue',
  purple: 'bg-label-purple',
  gray: 'bg-label-gray',
}

export function useLabelColor() {
  const labels = useLabels()
  return (name: string) => labelDots[labels.find((label) => label.name === name)?.color ?? 'gray']
}

export const labelColorOptions = (Object.keys(labelDots) as LabelColor[]).map((color) => ({
  value: color,
  label: color[0]!.toUpperCase() + color.slice(1),
  icon: <span aria-hidden="true" className={cn('mx-1 size-2 shrink-0 rounded-full', labelDots[color])} />,
}))

// Every label, as picker options with their colored dot. Like the color options' dots, it takes a 16px icon's room
// (mx-1), so names line up with the search text and the "Create …" row.
export function useLabelOptions() {
  const labelColor = useLabelColor()
  return useLabels().map((label) => ({
    value: label.name,
    label: label.name,
    icon: <span aria-hidden="true" className={cn('mx-1 size-2 shrink-0 rounded-full', labelColor(label.name))} />,
  }))
}

// How each relation type reads as a heading on the issue it's on.
export const relationLabels: Record<RelationType, string> = {
  'blocked-by': 'Blocked by',
  blocks: 'Blocks',
  related: 'Related',
  'duplicate-of': 'Duplicate of',
  'duplicated-by': 'Duplicated by',
}

export function useIssueOptions(leaveOut: Set<number>) {
  return useIssues()
    .filter((issue) => !leaveOut.has(issue.number))
    .map((issue) => ({ value: String(issue.number), label: `${issue.key} ${issue.title}`, icon: <StatusIcon status={issue.status} /> }))
}

export const UNASSIGNED = 'unassigned'

export const unassignedOption = {
  value: UNASSIGNED,
  label: 'Unassigned',
  icon: <UserCircleIcon aria-hidden="true" className="size-4 text-fg-subtle" />,
}

// A person's 20px avatar takes a 16px icon's room (-mx-0.5) and shares its center, so names line up with the labels
// of the rows and options beside it: Unassigned's icon, and Status and Priority in the issue sidebar.
export const personOption = (person: Person) => ({
  value: person.id,
  label: person.name,
  icon: <Avatar name={person.name} src={person.avatarUrl} agent={person.agent} size="sm" className="-mx-0.5" />,
})

export function useAssigneeOptions() {
  return [unassignedOption, ...usePeople().map((person) => ({ ...personOption(person), detail: person.agent ? 'Agent' : undefined }))]
}
