import { ArchiveBoxArrowDownIcon, CalendarIcon, EnvelopeIcon, EnvelopeOpenIcon, InboxArrowDownIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { preloadIssue } from '@/data/activity'
import { type InboxEntry, type Notification, markRead } from '@/data/inbox'
import { usePeople } from '@/data/issues'
import { cn } from '@/design-system/cn'
import PersonAvatar from './person-avatar'
import CheckStateIcon from './check-state-icon'
import Button from '@/design-system/components/button'
import { markdownText } from '@/design-system/markdown'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { ChangeText, Time, Value } from './describe-event'
import type { Name } from './event-text'
import StatusIcon from './status-icon'
import PullRequestIcon from '@/design-system/components/pull-request-icon'

// What happened, after the name of who did it.
function whatHappened({ reason, event }: Notification, name: Name): ReactNode {
  if (event.kind === 'comment') {
    const said = reason === 'mention' ? 'mentioned you' : reason === 'reply' ? 'replied to your comment' : 'commented'
    return `${said}: ${markdownText(event.body)}`
  }
  if (event.kind === 'created') return reason === 'assigned' ? 'created the issue and assigned it to you' : 'created the issue'
  if (event.kind === 'assignee' && reason === 'assigned') return 'assigned the issue to you'
  return <ChangeText event={event} name={name} />
}

type RowProps = { entry: InboxEntry; name: Name; open: boolean; onArchive: (issue: number) => void }

function InboxRow({ entry: { latest, unread, archived }, name, open, onArchive }: RowProps) {
  const { issue, event } = latest
  const toggle = unread ? 'Mark as read' : 'Mark as unread'
  const move = archived ? 'Move to inbox' : 'Archive'
  return (
    <li
      data-inbox-issue={issue.number}
      data-selected={open || undefined}
      className="group/row relative flex items-center gap-3 rounded-md py-2 ps-4 pe-2 transition-colors duration-100 ease-out hover:bg-hover data-selected:bg-selected"
    >
      {/* In the row's leading padding, so a read row wastes no width on it. */}
      {unread && <span aria-hidden="true" className="absolute start-1.5 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-accent" />}
      {event.userId ? (
        <PersonAvatar id={event.userId} size="lg" />
      ) : event.kind === 'pr-merged' || event.kind === 'pr-moved' ? (
        <span className="flex size-8 shrink-0 items-center justify-center">
          <StatusIcon status={event.kind === 'pr-moved' ? event.to.status : 'done'} />
        </span>
      ) : event.kind === 'pr-linked' || event.kind === 'pr-review' || event.kind === 'pr-closed' ? (
        <span className="flex size-8 shrink-0 items-center justify-center">
          <PullRequestIcon state={event.kind === 'pr-closed' ? 'closed' : 'open'} />
        </span>
      ) : event.kind === 'pr-checks' ? (
        <span className="flex size-8 shrink-0 items-center justify-center">
          <CheckStateIcon state={event.to.checks} />
        </span>
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center">
          <CalendarIcon aria-hidden="true" className="size-4 text-fg-muted" />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/inbox/$key"
          params={{ key: issue.key }}
          search={true}
          onPointerEnter={() => preloadIssue(issue.number)}
          onFocus={() => preloadIssue(issue.number)}
          aria-current={open ? 'page' : undefined}
          hash={event.kind === 'comment' ? `comment-${event.id}` : undefined}
          className="flex min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {unread && <span className="sr-only">Unread:</span>}
          <StatusIcon status={issue.status} />
          <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issue.key}</span>
          <span className={cn('truncate text-fg', unread && 'font-medium')}>{issue.title}</span>
        </Link>
        <div className="flex min-w-0 items-baseline gap-2 text-sm text-fg-muted">
          <p className="min-w-0 flex-1 truncate">
            {/* A due date reached, or a merge on GitHub, has no one in Tack behind it. */}
            {event.userId && <Value>{name(event.userId)}</Value>} {whatHappened(latest, name)}
          </p>
          {/* On a phone the buttons always show, so the time moves under the title, leaving the title the width. */}
          <span className="relative z-10 hidden shrink-0 pointer-coarse:block">
            <Time iso={event.createdAt} />
          </span>
        </div>
      </div>
      {/* The time and the buttons share the row's end: hovering the row, or keyboard focus in it, swaps the time for them. */}
      <span className="relative z-10 grid shrink-0 items-center justify-items-end">
        <span className="pointer-events-none col-start-1 row-start-1 text-sm text-fg-muted transition-opacity duration-100 ease-out group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 pointer-coarse:hidden">
          <Time iso={event.createdAt} />
        </span>
        <span className="col-start-1 row-start-1 flex opacity-0 transition-opacity duration-100 ease-out group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 pointer-coarse:opacity-100">
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label={toggle} onClick={() => markRead([issue.number], unread)} />}>
              {unread ? <EnvelopeOpenIcon aria-hidden="true" /> : <EnvelopeIcon aria-hidden="true" />}
            </TooltipTrigger>
            <TooltipContent>{toggle}</TooltipContent>
          </Tooltip>
          <Tooltip shortcut="e">
            <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label={move} onClick={() => onArchive(issue.number)} />}>
              {archived ? <InboxArrowDownIcon aria-hidden="true" /> : <ArchiveBoxArrowDownIcon aria-hidden="true" />}
            </TooltipTrigger>
            <TooltipContent>
              {move}
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
        </span>
      </span>
    </li>
  )
}

// Your notifications, one row per issue, newest first. Opening one shows the issue beside the list, at the comment
// if it's about one; open is the key of the one showing.
export default function InboxList({ entries, open, onArchive }: { entries: InboxEntry[]; open?: string; onArchive: (issue: number) => void }) {
  const people = usePeople()
  const name: Name = (id) => people.find((person) => person.id === id)?.name ?? 'Someone'
  return (
    <ul className="flex flex-col gap-0.5 p-2">
      {entries.map((entry) => (
        <InboxRow key={entry.latest.issue.number} entry={entry} name={name} open={entry.latest.issue.key === open} onArchive={onArchive} />
      ))}
    </ul>
  )
}
