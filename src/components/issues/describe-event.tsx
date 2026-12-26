import { CalendarIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '@/design-system/cn'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import { type RelationType, issueKey, useProjects } from '@/data/issues'
import { dayLabel } from '@/design-system/day'
import CheckStateIcon from './check-state-icon'
import { type Change, type Name, fullDate, labelDiff } from './event-text'
import { priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

// How the activity feed and the Inbox say what happened on an issue.

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// "marked this as blocked by TCK-5".
const relationPhrases: Record<RelationType, string> = {
  blocks: 'blocking',
  'blocked-by': 'blocked by',
  related: 'related to',
  'duplicate-of': 'a duplicate of',
  'duplicated-by': 'duplicated by',
}

// The full date shows on hover, in the app's own tooltip. A <time> takes no name from its text, so the tooltip names it.
export const Time = ({ iso }: { iso: string }) => (
  <Tooltip type="label">
    <TooltipTrigger render={<time dateTime={iso} />}>{timeAgo(iso)}</TooltipTrigger>
    <TooltipContent>{fullDate.format(new Date(iso))}</TooltipContent>
  </Tooltip>
)

export const Value = ({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>

// A project's current name; a deleted one had no issues left, but its moves stay in their activity.
function ProjectName({ id }: { id: number }) {
  const project = useProjects().find((one) => one.id === id)
  return project ? <Value>{project.name}</Value> : 'a deleted project'
}

// The icon of each kind of change; null for one with none, which shows who made it.
const icons: { [K in Change['kind']]: ((event: Extract<Change, { kind: K }>, calendarSize: string) => ReactNode) | null } = {
  created: null,
  status: (event) => <StatusIcon status={event.to} />,
  priority: (event) => <PriorityIcon priority={event.to} />,
  assignee: null,
  labels: null,
  parent: null,
  relation: null,
  'due-date': null,
  due: (_, calendarSize) => <CalendarIcon aria-hidden="true" className={cn(calendarSize, 'text-fg-muted')} />,
  project: null,
  'pr-merged': () => <StatusIcon status="done" />,
  'pr-linked': () => <PullRequestIcon state="open" />,
  'pr-closed': () => <PullRequestIcon state="closed" />,
  'pr-moved': (event) => <StatusIcon status={event.to.status} />,
  'pr-review': () => <PullRequestIcon state="open" />,
  'pr-checks': (event) => <CheckStateIcon state={event.to.checks} />,
}

export const ChangeIcon = ({ event, calendarSize, fallback }: { event: Change; calendarSize: string; fallback?: ReactNode }) =>
  icons[event.kind]?.(event as never, calendarSize) ?? fallback

// "Bug, Design and Docs", with each name emphasized.
const names = (items: string[]) =>
  list.formatToParts(items).map((part, index) => (part.type === 'element' ? <Value key={index}>{part.value}</Value> : part.value))

// An emphasized value that's also a link, underlined at rest so it reads as one.
const linkClass = 'font-medium text-fg underline decoration-fg-subtle underline-offset-2 hover:decoration-fg'

// What a change did, said after the name of who did it. null when it changed nothing worth saying. links: a pull
// request's number opens it on GitHub and a related issue's key opens it, as in the activity feed; the Inbox leaves
// them out, since its whole row is already a link.
export function ChangeText({ event, name, links = false }: { event: Change; name: Name; links?: boolean }): ReactNode {
  const pr = ({ number, url }: { number: number; url: string }) =>
    links ? (
      <a href={url} target="_blank" rel="noreferrer" className={linkClass}>
        #{number}
      </a>
    ) : (
      <Value>#{number}</Value>
    )
  switch (event.kind) {
    case 'created':
      return 'created the issue'
    case 'status':
      return (
        <>
          changed status from <Value>{statusLabels[event.from]}</Value> to <Value>{statusLabels[event.to]}</Value>
        </>
      )
    case 'priority':
      if (event.from === 'none')
        return (
          <>
            set priority to <Value>{priorityLabels[event.to]}</Value>
          </>
        )
      if (event.to === 'none')
        return (
          <>
            removed priority <Value>{priorityLabels[event.from]}</Value>
          </>
        )
      return (
        <>
          changed priority from <Value>{priorityLabels[event.from]}</Value> to <Value>{priorityLabels[event.to]}</Value>
        </>
      )
    case 'assignee':
      if (!event.to)
        return (
          <>
            unassigned <Value>{name(event.from)}</Value>
          </>
        )
      if (!event.from)
        return (
          <>
            assigned the issue to <Value>{name(event.to)}</Value>
          </>
        )
      return (
        <>
          reassigned the issue from <Value>{name(event.from)}</Value> to <Value>{name(event.to)}</Value>
        </>
      )
    case 'labels': {
      const { added, removed } = labelDiff(event)
      const word = (labels: string[]) => (labels.length === 1 ? 'label' : 'labels')
      if (added.length && removed.length)
        return (
          <>
            added {names(added)} and removed {names(removed)}
          </>
        )
      if (added.length)
        return (
          <>
            added {word(added)} {names(added)}
          </>
        )
      if (removed.length)
        return (
          <>
            removed {word(removed)} {names(removed)}
          </>
        )
      return null
    }
    case 'parent': {
      const key = (number: number) => <Value>{issueKey(number)}</Value>
      if (event.to === null) return event.from === null ? null : <>removed the parent issue {key(event.from)}</>
      if (event.from === null) return <>made this a sub-issue of {key(event.to)}</>
      return (
        <>
          changed the parent issue from {key(event.from)} to {key(event.to)}
        </>
      )
    }
    case 'relation': {
      const relation = event.to ?? event.from
      if (!relation) return null
      const key = issueKey(relation.number)
      return (
        <>
          {event.to ? 'marked' : 'unmarked'} this as {relationPhrases[relation.type]} {/* "…" until the issues arrive. */}
          {links && key !== '…' ? (
            <Link to="/issues/$key" params={{ key: key.toLowerCase() }} className={linkClass}>
              {key}
            </Link>
          ) : (
            <Value>{key}</Value>
          )}
        </>
      )
    }
    case 'due-date': {
      const day = (value: string) => <Value>{dayLabel(value)}</Value>
      if (event.to === null) return event.from === null ? null : <>removed the due date {day(event.from)}</>
      if (event.from === null) return <>set the due date to {day(event.to)}</>
      return (
        <>
          changed the due date from {day(event.from)} to {day(event.to)}
        </>
      )
    }
    case 'project':
      return (
        <>
          moved this from <ProjectName id={event.from} /> to <ProjectName id={event.to} />
        </>
      )
    // Recorded with no user, so it reads on its own.
    case 'due':
      return (
        <>
          Due date reached: <Value>{dayLabel(event.to)}</Value>
        </>
      )
    case 'pr-merged':
      return (
        <>
          GitHub moved this from <Value>{statusLabels[event.from]}</Value> to <Value>Done</Value> when pull request {pr(event.to)} merged
        </>
      )
    case 'pr-moved':
      return (
        <>
          GitHub moved this from <Value>{statusLabels[event.from]}</Value> to <Value>{statusLabels[event.to.status]}</Value> for pull request{' '}
          {pr(event.to)}
        </>
      )
    case 'pr-linked':
      return (
        <>
          Pull request {pr(event.to)} {event.to.title} {event.to.fixes ? 'fixes' : 'mentions'} this
        </>
      )
    case 'pr-closed':
      return <>Pull request {pr(event.to)} was closed without merging</>
    case 'pr-review':
      return (
        <>
          <Value>{event.to.reviewer}</Value> {event.to.state === 'approved' ? 'approved' : 'requested changes on'} pull request {pr(event.to)}
        </>
      )
    case 'pr-checks':
      return (
        <>
          Checks {event.to.checks === 'failing' ? 'failed' : 'passed'} on pull request {pr(event.to)}
        </>
      )
  }
}
