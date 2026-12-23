import { ArchiveBoxArrowDownIcon, EnvelopeIcon, EnvelopeOpenIcon, InboxArrowDownIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useEffect, useRef } from 'react'
import { preloadIssue } from '@/data/activity'
import { type InboxEntry, type Notification, markRead } from '@/data/inbox'
import { useIssueByKey, usePersonName } from '@/data/issues'
import { cn } from '@/design-system/cn'
import PersonAvatar from './person-avatar'
import Button from '@/design-system/components/button'
import { markdownText } from '@/design-system/markdown'
import { focusBeside } from '@/design-system/page-focus'
import { useShortcut } from '@/design-system/shortcuts'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { ChangeIcon, ChangeText, Time, Value } from './describe-event'
import type { Name } from './event-text'
import { statusLabels } from './options'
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

const ARCHIVE_KEY = 'e'
const ROW = '[data-inbox-issue]'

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
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center">
          {event.kind !== 'comment' && <ChangeIcon event={event} calendarSize="size-4" />}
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
          <span className="sr-only">{statusLabels[issue.status]}</span>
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
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Mark ${issue.key} as ${unread ? 'read' : 'unread'}`}
                  onClick={() => markRead([issue.number], unread)}
                />
              }
            >
              {unread ? <EnvelopeOpenIcon aria-hidden="true" /> : <EnvelopeIcon aria-hidden="true" />}
            </TooltipTrigger>
            <TooltipContent>{toggle}</TooltipContent>
          </Tooltip>
          <Tooltip shortcut={ARCHIVE_KEY}>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={archived ? `Move ${issue.key} to inbox` : `Archive ${issue.key}`}
                  onClick={(event) => {
                    // Only from the keyboard (detail 0): after a mouse click E should take the row under the pointer.
                    const row = event.currentTarget.closest(ROW)
                    if (row && event.detail === 0) focusBeside(row, ROW)
                    onArchive(issue.number)
                  }}
                />
              }
            >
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
  const name = usePersonName()
  const list = useRef<HTMLUListElement>(null)
  // By number, so moving the open issue to another project, which changes its key, isn't opening another one.
  const issue = useIssueByKey(open ?? '')?.number
  // Focus follows what J, K or archiving opens, so E takes the issue on screen; closing it returns to its row. null: open
  // since the page loaded.
  const shown = useRef<number | null | undefined>(open ? null : undefined)
  useEffect(() => {
    if (open && issue === undefined) return
    const before = shown.current
    shown.current = issue
    if (before === null || before === issue) return
    // A row or question opened from the list has it already.
    if (document.activeElement?.closest('main [aria-current=page]')) return
    list.current?.querySelector<HTMLElement>(`[data-inbox-issue="${issue ?? before}"] a`)?.focus()
  }, [open, issue])
  // E archives the row with focus, or else the one under the pointer, or else the one open, as in Linear.
  useShortcut(ARCHIVE_KEY, () => {
    const row = document.activeElement?.closest(ROW) ?? document.querySelector(`${ROW}:hover`)
    const target =
      row instanceof HTMLElement ? Number(row.dataset.inboxIssue) : entries.find((entry) => entry.latest.issue.number === issue)?.latest.issue.number
    if (target === undefined) return
    if (row) focusBeside(row, ROW)
    onArchive(target)
  })
  return (
    <ul ref={list} className="flex flex-col gap-0.5 p-2">
      {entries.map((entry) => (
        <InboxRow key={entry.latest.issue.number} entry={entry} name={name} open={entry.latest.issue.key === open} onArchive={onArchive} />
      ))}
    </ul>
  )
}
