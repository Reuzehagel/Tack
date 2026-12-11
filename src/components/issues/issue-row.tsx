import { Link } from '@tanstack/react-router'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import { type Issue, issueKey, people } from '@/data/issues'
import { priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

export default function IssueRow({ issue }: { issue: Issue }) {
  const assignee = people.find((person) => person.id === issue.assigneeId)

  return (
    <Link
      to="/issues/$number"
      params={{ number: String(issue.number) }}
      className="flex h-10 items-center gap-3 border-b border-edge px-4 text-base transition-colors duration-100 ease-out hover:bg-hover"
    >
      <span title={priorityLabels[issue.priority]} className="flex">
        <PriorityIcon priority={issue.priority} />
      </span>
      <span className="w-14 shrink-0 text-sm text-fg-muted tabular-nums">{issueKey(issue)}</span>
      <span title={statusLabels[issue.status]} className="flex">
        <StatusIcon status={issue.status} />
      </span>
      <span className="min-w-0 flex-1 truncate text-fg">{issue.title}</span>
      <span className="hidden gap-1.5 md:flex">
        {issue.labels.map((label) => (
          <Badge key={label}>{label}</Badge>
        ))}
      </span>
      <span className="flex w-5 justify-center">{assignee && <Avatar name={assignee.name} size="sm" />}</span>
      <time dateTime={issue.updatedAt} className="w-12 shrink-0 text-right text-sm text-fg-muted">
        {shortDate.format(new Date(issue.updatedAt))}
      </time>
    </Link>
  )
}
