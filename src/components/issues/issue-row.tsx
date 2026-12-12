import { Link } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Checkbox from '@/design-system/components/checkbox'
import IssueLabel from './issue-label'
import IssueMenu from './issue-menu'
import Combobox from '@/design-system/components/combobox'
import Badge from '@/design-system/components/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { type Issue, type Priority, type Status, isCompleted, updateIssue, useIssues, usePeople } from '@/data/issues'
import type { DisplayProperty } from '@/data/view'
import { priorityOptions, statusOptions } from './options'

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

type IssueRowProps = {
  issue: Issue
  properties: DisplayProperty[]
  selected: boolean
  // What the row's right-click menu changes: the whole selection when this row is in it, otherwise just this issue.
  selection: Issue[]
  // Whether any row is selected: then every checkbox shows, not only the hovered one.
  selecting: boolean
  // range: Shift was held, so select every row from the last one picked to this one.
  onSelect: (range: boolean) => void
}

export default function IssueRow({ issue, properties, selected, selection, selecting, onSelect }: IssueRowProps) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  // Blocked while an issue blocking it isn't finished; hovering the badge lists those issues.
  const issues = useIssues()
  const blockers = issue.relations.flatMap((relation) =>
    relation.type === 'blocked-by' ? issues.filter((other) => other.number === relation.number && !isCompleted(other)) : [],
  )
  const show = (property: DisplayProperty) => properties.includes(property)

  // The pickers can't sit inside the link, so the link stretches over the whole row through its ::after
  // and the pickers stack above it.
  return (
    <IssueMenu
      issue={issue}
      issues={selected ? selection : [issue]}
      selected={selected}
      className="group/row relative flex h-10 items-center gap-2 rounded-md px-1.5 text-base transition-colors duration-100 ease-out has-[[data-open]]:bg-hover hover:bg-hover data-open:bg-hover data-selected:bg-selected"
    >
      {/* Shows on hover or focus, and on every row once one is selected. */}
      <span
        className={cn(
          'relative z-10 flex opacity-0 transition-opacity duration-100 ease-out group-hover/row:opacity-100 focus-within:opacity-100',
          selecting && 'opacity-100',
        )}
      >
        <Checkbox
          aria-label={`Select ${issue.key}`}
          checked={selected}
          onClick={(event) => {
            event.preventDefault()
            onSelect(event.shiftKey)
          }}
        />
      </span>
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
      {show('id') && <span className="w-14 shrink-0 text-sm text-fg-muted tabular-nums">{issue.key}</span>}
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
        to="/issues/$key"
        params={{ key: issue.key }}
        className={cn(
          'min-w-0 flex-1 truncate after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
          issue.status === 'canceled' ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
        )}
      >
        {issue.title}
      </Link>
      {blockers.length > 0 && (
        <Tooltip>
          {/* Above the row's stretched link, so the pointer reaches it. */}
          <TooltipTrigger render={<Badge tone="danger" className="relative z-10" />}>Blocked</TooltipTrigger>
          <TooltipContent className="max-w-80 flex-col items-start gap-0.5">
            <span className="font-normal text-fg-inverted-muted">Blocked by</span>
            {blockers.map((blocker) => (
              <span key={blocker.number} className="max-w-full truncate">
                <span className="tabular-nums">{blocker.key}</span> {blocker.title}
              </span>
            ))}
          </TooltipContent>
        </Tooltip>
      )}
      {show('labels') && (
        <span className="hidden gap-1.5 md:flex">
          {issue.labels.map((label) => (
            <IssueLabel key={label} name={label} />
          ))}
        </span>
      )}
      {show('assignee') && (
        <span className="flex w-5 justify-center">{assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} size="sm" />}</span>
      )}
      {show('updated') && (
        <time dateTime={issue.updatedAt} className="w-12 shrink-0 text-right text-sm text-fg-muted">
          {shortDate.format(new Date(issue.updatedAt))}
        </time>
      )}
    </IssueMenu>
  )
}
