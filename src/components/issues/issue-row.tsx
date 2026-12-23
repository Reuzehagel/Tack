import { Link } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Checkbox from '@/design-system/components/checkbox'
import { DueDate } from './due-date'
import IssueLabel from './issue-label'
import BlockingChips from './blocking-chips'
import SubIssueChip from './sub-issue-chip'
import { AgentHeard } from './agent-heard'
import { WaitingOnChip } from './waiting-on'
import IssueMenu from './issue-menu'
import { useJustDone } from './just-done'
import type { RowDrag } from './list-drag'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import Combobox from '@/design-system/components/combobox'
import { preloadIssue } from '@/data/activity'
import { type Issue, type Priority, type Status, isCompleted, issueKey, updateIssue, usePeople, useProjects } from '@/data/issues'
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
  drag: RowDrag
  // A sub-issue sits indented under its parent: a tree line per level (threaded.ts), one level in a narrow list.
  rails: boolean[]
  narrowRails: boolean[]
  subIssues?: { finished: number; total: number }
}

// Each level is one icon wide, its line under the parent's first icon and a curved branch into this row at its own level.
function Rails({ rails, className }: { rails: boolean[]; className: string }) {
  return rails.map((more, level) => (
    <span key={level} aria-hidden="true" className={cn('relative w-5 shrink-0 self-stretch', className)}>
      {(more || level === rails.length - 1) && (
        <svg viewBox="0 0 28 42" fill="none" className="absolute start-0 top-0 h-10.5 w-7 text-edge-strong rtl:-scale-x-100">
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
  ))
}

// The first two labels, or one in a narrow list, then how many more. They shorten before the title does.
function RowLabels({ names }: { names: string[] }) {
  if (names.length === 0) return null
  const more = (shown: number, className: string) =>
    names.length > shown && (
      <Tooltip type="label">
        <TooltipTrigger render={<span className={cn('relative z-10 shrink-0 text-sm text-fg-muted tabular-nums', className)} />}>
          +{names.length - shown}
        </TooltipTrigger>
        <TooltipContent>{names.slice(shown).join(', ')}</TooltipContent>
      </Tooltip>
    )
  return (
    <span
      // Never narrower than each label's dot and first letter, and the count.
      className={cn(
        'flex shrink-99 items-center gap-1.5 @max-md:hidden',
        names.length === 1 ? 'min-w-8' : names.length === 2 ? 'min-w-16 @2xl:min-w-18' : 'min-w-16 @2xl:min-w-26',
      )}
    >
      {names.slice(0, 2).map((name, index) => (
        <IssueLabel key={name} name={name} className={cn('min-w-8 shrink', index > 0 && '@max-2xl:hidden')} />
      ))}
      {more(1, '@2xl:hidden')}
      {more(2, '@max-2xl:hidden')}
    </span>
  )
}

// The parts a row drops go by the list's own width (its container, in issue-list.tsx): below @2xl it shows only the most
// pressing of who it waits on, its blockers and its due date (data-signal), so the title always keeps some room.
export default function IssueRow({
  issue,
  properties,
  selected,
  selection,
  selecting,
  onSelect,
  drag,
  rails,
  narrowRails,
  subIssues,
}: IssueRowProps) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  const project = useProjects().find((one) => one.id === issue.projectId)
  const justDone = useJustDone(issue)
  const show = (property: DisplayProperty) => properties.includes(property)

  // The pickers can't sit inside the link, so the link stretches over the whole row through its ::after
  // and the pickers stack above it.
  return (
    <IssueMenu
      issue={issue}
      issues={selected ? selection : [issue]}
      selected={selected}
      {...drag}
      data-just-done={justDone || undefined}
      className="issue-row group/row relative flex h-10 items-center gap-2 rounded-md px-1.5 text-base transition-[background-color,opacity] duration-100 ease-out select-none has-[[data-open]]:bg-hover hover:bg-hover data-dragging:opacity-40 data-open:bg-hover data-selected:bg-selected data-drop:bg-accent-subtle data-drop:outline-2 data-drop:-outline-offset-2 data-drop:outline-ring before:pointer-events-none before:absolute before:inset-x-1 before:hidden before:h-0.5 before:rounded-full before:bg-accent data-[drop-line=after]:before:-bottom-0.5 data-[drop-line=after]:before:block data-[drop-line=before]:before:-top-0.5 data-[drop-line=before]:before:block @max-2xl:[&_[data-signal]~[data-signal]]:hidden"
    >
      <span
        className={cn(
          'relative z-10 flex opacity-0 transition-opacity duration-100 ease-out group-hover/row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100',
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
      <Rails rails={rails} className="@max-2xl:hidden" />
      <Rails rails={narrowRails} className="@2xl:hidden" />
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
      {show('id') && <span className="min-w-(--key-width) shrink-0 text-sm whitespace-nowrap text-fg-muted tabular-nums">{issue.key}</span>}
      {show('status') && (
        <span className="issue-row-status relative z-10 flex">
          <Combobox
            variant="icon"
            label="Status"
            items={statusOptions}
            value={issue.status}
            onValueChange={(status) => updateIssue(issue.number, { status: status as Status })}
          />
        </span>
      )}
      <Link
        to="/issues/$key"
        params={{ key: issue.key }}
        onPointerEnter={() => preloadIssue(issue.number)}
        onFocus={() => preloadIssue(issue.number)}
        draggable={false}
        className={cn(
          'min-w-10 shrink grow basis-40 @xs:min-w-16 truncate after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
          isCompleted(issue) ? 'text-fg-muted' : 'text-fg',
          issue.status === 'canceled' && 'line-through decoration-fg-subtle',
        )}
      >
        <span data-done={issue.status === 'done' || undefined} className="issue-row-title">
          {issue.title}
        </span>
        {rails.length > 0 && issue.parentNumber !== null && <span className="sr-only">, sub-issue of {issueKey(issue.parentNumber)}</span>}
      </Link>
      <AgentHeard issue={issue} className="relative z-10 @max-4xl:hidden" />
      <WaitingOnChip issue={issue.number} />
      <BlockingChips issue={issue} />
      {subIssues && <SubIssueChip issue={issue} {...subIssues} />}
      {show('labels') && <RowLabels names={issue.labels} />}
      {show('project') && <span className="w-20 shrink-0 truncate text-sm text-fg-muted @max-4xl:hidden">{project?.name}</span>}
      {show('due') && <DueDate issue={issue} row />}
      {show('assignee') && (
        <span className="flex w-5 shrink-0 justify-center @max-xs:hidden">
          {assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} agent={assignee.agent} size="sm" />}
        </span>
      )}
      {show('created') && (
        <time
          dateTime={issue.createdAt}
          className={cn('w-12 shrink-0 text-right text-sm text-fg-muted', show('updated') ? '@max-2xl:hidden' : '@max-md:hidden')}
        >
          {shortDate.format(new Date(issue.createdAt))}
        </time>
      )}
      {show('updated') && (
        <time dateTime={issue.updatedAt} className="w-12 shrink-0 text-right text-sm text-fg-muted @max-md:hidden">
          {shortDate.format(new Date(issue.updatedAt))}
        </time>
      )}
    </IssueMenu>
  )
}
