import { CalendarIcon, EnvelopeIcon, EnvelopeOpenIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { type InboxEntry, type Notification, markRead } from '@/data/inbox'
import { usePeople } from '@/data/issues'
import { cn } from '@/design-system/cn'
import PersonAvatar from './person-avatar'
import Button from '@/design-system/components/button'
import { markdownText } from '@/design-system/markdown'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { ChangeText, Time, Value } from './describe-event'
import type { Name } from './event-text'
import StatusIcon from './status-icon'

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

function InboxRow({ entry: { latest, unread }, name }: { entry: InboxEntry; name: Name }) {
  const { issue, event } = latest
  const toggle = unread ? 'Mark as read' : 'Mark as unread'
  return (
    <li className="group/row relative flex items-center gap-3 rounded-md px-2 py-2 transition-colors duration-100 ease-out hover:bg-hover">
      <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', unread && 'bg-accent')} />
      {event.userId ? (
        <PersonAvatar id={event.userId} />
      ) : event.kind === 'pr-merged' ? (
        <span className="flex size-5 shrink-0 items-center justify-center">
          <StatusIcon status="done" />
        </span>
      ) : (
        <CalendarIcon aria-hidden="true" className="size-5 shrink-0 p-0.5 text-fg-muted" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Link
          to="/issues/$key"
          params={{ key: issue.key }}
          hash={event.kind === 'comment' ? `comment-${event.id}` : undefined}
          className="flex min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {unread && <span className="sr-only">Unread:</span>}
          <StatusIcon status={issue.status} />
          <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issue.key}</span>
          <span className={cn('truncate text-fg', unread && 'font-medium')}>{issue.title}</span>
        </Link>
        {/* The time sits under the title, not beside it, so the title gets the width on a phone. */}
        <div className="flex min-w-0 items-baseline gap-2 text-sm text-fg-muted">
          <p className="min-w-0 flex-1 truncate">
            {/* A due date reached, or a merge on GitHub, has no one in Tack behind it. */}
            {event.userId && <Value>{name(event.userId)}</Value>} {whatHappened(latest, name)}
          </p>
          <span className="relative z-10 shrink-0">
            <Time iso={event.createdAt} />
          </span>
        </div>
      </div>
      {/* Shows on hover or focus, like the issue row's checkbox, and always where there's no hover to reveal it. */}
      <span className="relative z-10 flex shrink-0 opacity-0 transition-opacity duration-100 ease-out group-hover/row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label={toggle} onClick={() => markRead([issue.number], unread)} />}>
            {unread ? <EnvelopeOpenIcon aria-hidden="true" /> : <EnvelopeIcon aria-hidden="true" />}
          </TooltipTrigger>
          <TooltipContent>{toggle}</TooltipContent>
        </Tooltip>
      </span>
    </li>
  )
}

// Your notifications, one row per issue, newest first. Opening one shows the issue, at the comment if it's about one.
export default function InboxList({ entries }: { entries: InboxEntry[] }) {
  const people = usePeople()
  const name: Name = (id) => people.find((person) => person.id === id)?.name ?? 'Someone'
  return (
    <ul className="flex flex-col gap-0.5 p-2">
      {entries.map((entry) => (
        <InboxRow key={entry.latest.issue.number} entry={entry} name={name} />
      ))}
    </ul>
  )
}
