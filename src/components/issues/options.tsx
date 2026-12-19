import { UserCircleIcon } from '@heroicons/react/16/solid'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import { type LabelColor, type Priority, type RelationType, type Status, useIssues, useLabels, usePeople } from '@/data/issues'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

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

// Number keys pick an option in the row pickers, in list order: status from 1, priority from 0 (none).
export const statusOptions = (['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled'] as const).map((status, index) => ({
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

const labelDots: Record<LabelColor, string> = {
  red: 'bg-label-red',
  orange: 'bg-label-orange',
  green: 'bg-label-green',
  blue: 'bg-label-blue',
  purple: 'bg-label-purple',
  gray: 'bg-label-gray',
}

// A label's color comes from the labels table; one it doesn't know is gray.
export function useLabelColor() {
  const labels = useLabels()
  return (name: string) => labelDots[labels.find((label) => label.name === name)?.color ?? 'gray']
}

// The colors a label can take, as picker options with their dot.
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

// Every issue but the ones left out, as picker options: its key and title, with its status icon.
export function useIssueOptions(leaveOut: Set<number>) {
  return useIssues()
    .filter((issue) => !leaveOut.has(issue.number))
    .map((issue) => ({ value: String(issue.number), label: `${issue.key} ${issue.title}`, icon: <StatusIcon status={issue.status} /> }))
}

export const UNASSIGNED = 'unassigned'

// A person's 20px avatar takes a 16px icon's room (-mx-0.5) and shares its center, so names line up with the labels
// of the rows and options beside it: Unassigned's icon, and Status and Priority in the issue sidebar.
export function useAssigneeOptions() {
  return [
    { value: UNASSIGNED, label: 'Unassigned', icon: <UserCircleIcon className="text-fg-subtle" /> },
    ...usePeople().map((person) => ({
      value: person.id,
      label: person.name,
      icon: <Avatar name={person.name} src={person.avatarUrl} agent={person.agent} size="sm" className="-mx-0.5" />,
      detail: person.agent ? 'Agent' : undefined,
    })),
  ]
}
