import { Link } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import { type Issue, issueKey, people } from '@/data/issues'
import type { DisplayProperty } from '@/data/view'
import { priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

export default function IssueRow({ issue, properties }: { issue: Issue; properties: DisplayProperty[] }) {
  const assignee = people.find((person) => person.id === issue.assigneeId)
  const show = (property: DisplayProperty) => properties.includes(property)

  return (
    <Link
      to="/issues/$number"
      params={{ number: String(issue.number) }}
      className="relative flex h-10 items-center gap-3 rounded-md px-2 text-base transition-colors duration-100 ease-out before:absolute before:inset-x-0 before:-inset-y-px hover:bg-hover focus-visible:-outline-offset-2"
    >
      {show('priority') && (
        <span title={priorityLabels[issue.priority]} className="flex">
          <PriorityIcon priority={issue.priority} />
        </span>
      )}
      {show('id') && <span className="w-14 shrink-0 text-sm text-fg-muted tabular-nums">{issueKey(issue)}</span>}
      {show('status') && (
        <span title={statusLabels[issue.status]} className="flex">
          <StatusIcon status={issue.status} />
        </span>
      )}
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          issue.status === 'canceled' ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
        )}
      >
        {issue.title}
      </span>
      {show('labels') && (
        <span className="hidden gap-1.5 md:flex">
          {issue.labels.map((label) => (
            <Badge key={label}>{label}</Badge>
          ))}
        </span>
      )}
      {show('assignee') && (
        <span className="flex w-5 justify-center">{assignee && <Avatar name={assignee.name} size="sm" />}</span>
      )}
      {show('updated') && (
        <time dateTime={issue.updatedAt} className="w-12 shrink-0 text-right text-sm text-fg-muted">
          {shortDate.format(new Date(issue.updatedAt))}
        </time>
      )}
    </Link>
  )
}
