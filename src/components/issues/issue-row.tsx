import { Link } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import IssueLabel from './issue-label'
import IssueMenu from './issue-menu'
import Combobox from '@/design-system/components/combobox'
import { type Issue, type Priority, type Status, issueKey, updateIssue, usePeople } from '@/data/issues'
import type { DisplayProperty } from '@/data/view'
import { priorityOptions, statusOptions } from './options'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

export default function IssueRow({ issue, properties }: { issue: Issue; properties: DisplayProperty[] }) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  const show = (property: DisplayProperty) => properties.includes(property)

  // The pickers can't sit inside the link, so the link stretches over the whole row through its ::after
  // and the pickers stack above it.
  return (
    <IssueMenu
      issue={issue}
      className="relative flex h-10 items-center gap-2 rounded-md px-1.5 text-base transition-colors duration-100 ease-out has-[[data-open]]:bg-hover hover:bg-hover data-open:bg-hover"
    >
      {show('priority') && (
        <Combobox
          variant="icon"
          label="Priority"
          items={priorityOptions}
          value={issue.priority}
          onValueChange={(priority) => updateIssue(issue.number, { priority: priority as Priority })}
          className="relative z-10"
        />
      )}
      {show('id') && <span className="w-14 shrink-0 text-sm text-fg-muted tabular-nums">{issueKey(issue)}</span>}
      {show('status') && (
        <Combobox
          variant="icon"
          label="Status"
          items={statusOptions}
          value={issue.status}
          onValueChange={(status) => updateIssue(issue.number, { status: status as Status })}
          className="relative z-10"
        />
      )}
      <Link
        to="/issues/$number"
        params={{ number: String(issue.number) }}
        className={cn(
          'min-w-0 flex-1 truncate after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
          issue.status === 'canceled' ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
        )}
      >
        {issue.title}
      </Link>
      {show('labels') && (
        <span className="hidden gap-1.5 md:flex">
          {issue.labels.map((label) => (
            <IssueLabel key={label} name={label} />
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
    </IssueMenu>
  )
}
