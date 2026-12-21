import { Link } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Checkbox from '@/design-system/components/checkbox'
import { DueDate } from './due-date'
import IssueLabel from './issue-label'
import BlockingChips from './blocking-chips'
import { AgentHeard } from './agent-heard'
import { WaitingOnChip } from './waiting-on'
import IssueMenu from './issue-menu'
import type { RowDrag } from './list-drag'
import Combobox from '@/design-system/components/combobox'
import { preloadIssue } from '@/data/activity'
import { type Issue, type Priority, type Status, issueKey, updateIssue, usePeople, useProjects } from '@/data/issues'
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
  drag?: RowDrag
  // One per parent shown above it in the list, the nearest last: whether the tree line at that level runs on below
  // this row. A sub-issue sits indented under its parent.
  rails?: boolean[]
  // Its own sub-issues, when it has any.
  subIssues?: { finished: number; total: number }
}

// How many sub-issues are finished, as a pie inside a ring.
function Progress({ finished, total }: { finished: number; total: number }) {
  const around = 2 * Math.PI * 2
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="2"
        stroke="currentColor"
        strokeWidth="4"
        strokeDasharray={`${(around * finished) / total} ${around}`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  )
}

export default function IssueRow({ issue, properties, selected, selection, selecting, onSelect, drag, rails = [], subIssues }: IssueRowProps) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  const project = useProjects().find((one) => one.id === issue.projectId)
  const show = (property: DisplayProperty) => properties.includes(property)

  // The pickers can't sit inside the link, so the link stretches over the whole row through its ::after
  // and the pickers stack above it.
  return (
    <IssueMenu
      issue={issue}
      issues={selected ? selection : [issue]}
      selected={selected}
      {...drag}
      className="group/row relative flex h-10 items-center gap-2 rounded-md px-1.5 text-base transition-[background-color,opacity] duration-100 ease-out select-none has-[[data-open]]:bg-hover hover:bg-hover data-dragging:opacity-40 data-open:bg-hover data-selected:bg-selected data-drop:bg-accent-subtle data-drop:outline-2 data-drop:-outline-offset-2 data-drop:outline-ring before:pointer-events-none before:absolute before:inset-x-1 before:hidden before:h-0.5 before:rounded-full before:bg-accent data-[drop-line=after]:before:-bottom-0.5 data-[drop-line=after]:before:block data-[drop-line=before]:before:-top-0.5 data-[drop-line=before]:before:block"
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
      {/* Each level is one icon wide, its line under the parent's first icon and a curved branch into this row at its own level. */}
      {rails.map((more, level) => (
        <span key={level} aria-hidden="true" className="relative w-5 shrink-0 self-stretch">
          {(more || level === rails.length - 1) && (
            <svg viewBox="0 0 28 42" fill="none" className="absolute top-0 left-0 h-10.5 w-7 text-edge-strong">
              {/* One path, since the line color is translucent and overlapping strokes would show darker. It starts at the
                  row's top, so the first sub-issue's line doesn't rise above its row, and a line that runs on fills the
                  2px gap below. x 12.5 sits a pixel right of the icon box's center, where the priority bars carry their
                  weight; the branch ends at the row's middle, 20.5, short of the icon. */}
              <path
                d={[
                  more ? 'M12.5 0V42' : '',
                  level === rails.length - 1 ? `${more ? '' : 'M12.5 0V13.5'}M12.5 13.5C15 16.5 18.5 20.5 23.5 20.5` : '',
                ].join('')}
                stroke="currentColor"
              />
            </svg>
          )}
        </span>
      ))}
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
        onPointerEnter={() => preloadIssue(issue.number)}
        onFocus={() => preloadIssue(issue.number)}
        draggable={false}
        className={cn(
          'min-w-0 flex-1 truncate after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
          issue.status === 'canceled' ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
        )}
      >
        {issue.title}
        {rails.length > 0 && issue.parentNumber !== null && <span className="sr-only">, sub-issue of {issueKey(issue.parentNumber)}</span>}
      </Link>
      <AgentHeard issue={issue} className="relative z-10 hidden md:block" />
      <WaitingOnChip issue={issue.number} />
      <BlockingChips issue={issue} />
      {subIssues && (
        <Badge className="max-md:hidden">
          <span className="flex text-fg-muted">
            <Progress {...subIssues} />
          </span>
          <span aria-hidden="true" className="text-fg-muted tabular-nums">
            {subIssues.finished}/{subIssues.total}
          </span>
          <span className="sr-only">
            {subIssues.finished} of {subIssues.total} sub-issues finished
          </span>
        </Badge>
      )}
      {show('labels') && (
        <span className="hidden gap-1.5 md:flex">
          {issue.labels.map((label) => (
            <IssueLabel key={label} name={label} />
          ))}
        </span>
      )}
      {show('project') && <span className="hidden w-20 shrink-0 truncate text-sm text-fg-muted md:block">{project?.name}</span>}
      {show('due') && <DueDate issue={issue} row />}
      {show('assignee') && (
        <span className="flex w-5 justify-center">
          {assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} agent={assignee.agent} size="sm" />}
        </span>
      )}
      {show('created') && (
        <time dateTime={issue.createdAt} className="w-12 shrink-0 text-right text-sm text-fg-muted">
          {shortDate.format(new Date(issue.createdAt))}
        </time>
      )}
      {show('updated') && (
        <time dateTime={issue.updatedAt} className="w-12 shrink-0 text-right text-sm text-fg-muted">
          {shortDate.format(new Date(issue.updatedAt))}
        </time>
      )}
    </IssueMenu>
  )
}
