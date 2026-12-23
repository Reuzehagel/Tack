import { FolderIcon, MinusCircleIcon, NoSymbolIcon } from '@heroicons/react/16/solid'
import { Link, useNavigate } from '@tanstack/react-router'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/design-system/components/hover-card'
import { Menu, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { type Issue, isCompleted, useIssues, useProjects } from '@/data/issues'
import { priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

type Kind = 'blocked-by' | 'blocks'

const kinds = {
  // Holding others up matters less where the title needs the room: in a narrow list that chip hides.
  'blocked-by': { Icon: MinusCircleIcon, color: 'text-fg-danger', label: 'Blocked by', hide: '' },
  blocks: { Icon: NoSymbolIcon, color: 'text-fg-warning', label: 'Blocking', hide: '@max-4xl:hidden' },
}

// An issue's open blockers and the open issues it holds up, each as an icon and a count. One issue previews on hover
// and the chip opens it; several list in a menu on click, with a tooltip saying how many.
export default function BlockingChips({ issue }: { issue: Issue }) {
  const issues = useIssues()
  const open = (type: Kind) =>
    issue.relations.flatMap((relation) =>
      relation.type === type ? issues.filter((other) => other.number === relation.number && !isCompleted(other)) : [],
    )
  // A finished issue holds nothing up any more.
  const blocking = isCompleted(issue) ? [] : open('blocks')
  const blockedBy = open('blocked-by')
  return (
    <>
      {blockedBy.length > 0 && <Chip kind="blocked-by" issues={blockedBy} />}
      {blocking.length > 0 && <Chip kind="blocks" issues={blocking} />}
    </>
  )
}

function Chip({ kind, issues }: { kind: Kind; issues: Issue[] }) {
  const navigate = useNavigate()
  const { Icon, color, label, hide } = kinds[kind]
  const face = (
    <>
      <Icon aria-hidden="true" className={color} />
      <span className="sr-only">{label}</span>
      <span className="tabular-nums">{issues.length}</span>
    </>
  )

  if (issues.length === 1) {
    const [only] = issues as [Issue]
    return (
      <HoverCard>
        {/* Above the row's stretched link, so the pointer and Tab reach it. */}
        <HoverCardTrigger
          render={
            <Button
              variant="tag"
              size="xs"
              data-signal={kind === 'blocked-by' || undefined}
              className={cn('relative z-10', hide)}
              render={<Link to="/issues/$key" params={{ key: only.key }} />}
            />
          }
        >
          {face}
        </HoverCardTrigger>
        <HoverCardContent>
          <IssueSummary issue={only} label={label} />
        </HoverCardContent>
      </HoverCard>
    )
  }

  return (
    <Menu>
      <Tooltip>
        <TooltipTrigger
          render={
            <MenuTrigger
              render={<Button variant="tag" size="xs" data-signal={kind === 'blocked-by' || undefined} className={cn('relative z-10', hide)} />}
            />
          }
        >
          {face}
        </TooltipTrigger>
        <TooltipContent>
          {label} {issues.length} issues
        </TooltipContent>
      </Tooltip>
      <MenuContent align="end" className="w-80">
        <MenuGroup>
          <MenuGroupLabel>{label}</MenuGroupLabel>
          {issues.map((other) => (
            <MenuItem key={other.number} onSelect={() => navigate({ to: '/issues/$key', params: { key: other.key } })}>
              <StatusIcon status={other.status} />
              <span className="shrink-0 text-fg-muted tabular-nums">{other.key}</span>
              <span className="min-w-0 flex-1 truncate">{other.title}</span>
              <PriorityIcon priority={other.priority} />
            </MenuItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  )
}

// One issue in a chip's hover card: what it is to this one, then its title, status, project and priority. The title links
// to it, stretched over the whole summary so any part of it opens it.
function IssueSummary({ issue, label }: { issue: Issue; label: string }) {
  const project = useProjects().find((one) => one.id === issue.projectId)
  return (
    <div className="group/summary relative flex flex-col gap-1">
      <span className="text-sm text-fg-muted">
        {label} <span className="tabular-nums">{issue.key}</span>
      </span>
      <Link
        to="/issues/$key"
        params={{ key: issue.key }}
        className="font-medium text-pretty decoration-fg-subtle underline-offset-2 group-hover/summary:underline after:absolute after:-inset-1.5 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-ring"
      >
        {issue.title}
      </Link>
      <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-fg-muted">
        <span className="flex items-center gap-1.5">
          <StatusIcon status={issue.status} />
          {statusLabels[issue.status]}
        </span>
        {project && (
          <span className="flex items-center gap-1.5">
            <FolderIcon aria-hidden="true" className="size-4 shrink-0" />
            {project.name}
          </span>
        )}
        {issue.priority !== 'none' && (
          <span className="flex items-center gap-1.5">
            <PriorityIcon priority={issue.priority} />
            {priorityLabels[issue.priority]}
          </span>
        )}
      </span>
    </div>
  )
}
