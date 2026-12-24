import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { preloadIssue } from '@/data/activity'
import type { Status } from '@/data/issues'
import { cn } from '@/design-system/cn'
import { shortTimeAgo } from '@/design-system/time-ago'
import { statusLabels } from './options'
import StatusIcon from './status-icon'

type InboxRowProps = {
  // A question's issue has no status until the issues load.
  issue: { number: number; key: string; title: string; status?: Status }
  // The picture of who it's from; from is their name, left out when no one in Tack is behind it, like a due date.
  picture: ReactNode
  from?: string
  at: string
  preview: ReactNode
  // Read rows are lighter; dot marks the unread ones.
  strong: boolean
  dot?: boolean
  open: boolean
  // The comment the issue opens at.
  hash?: string
  // Stands in for the time.
  badge?: ReactNode
  // Buttons that take the time's place while the row is hovered or holds keyboard focus; touch shows both.
  actions?: ReactNode
}

// A row laid out like an email: who and when, the issue's title, then two lines of what they said.
export default function InboxRow({ issue, picture, from, at, preview, strong, dot, open, hash, badge, actions }: InboxRowProps) {
  return (
    <li
      data-inbox-issue={issue.number}
      data-selected={open || undefined}
      className="group/row relative flex items-start gap-3 rounded-md py-2.5 ps-5 pe-3 transition-colors duration-100 ease-out hover:bg-hover data-selected:bg-selected"
    >
      {/* In the row's leading padding, centered on the picture. */}
      {dot && <span aria-hidden="true" className="absolute start-1.5 top-5.5 size-2 rounded-full bg-accent" />}
      <span className="flex size-8 shrink-0 items-center justify-center">{picture}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex h-5 min-w-0 items-center gap-2 text-sm text-fg-muted">
          {from && <span className={cn('truncate', strong && 'font-medium text-fg')}>{from}</span>}
          {/* The link says it, with the title. */}
          <span aria-hidden="true" className="shrink-0 tabular-nums">
            {issue.key}
          </span>
          <span className="ml-auto grid shrink-0 items-center justify-items-end pointer-coarse:flex pointer-coarse:gap-1">
            {badge ?? (
              <time
                dateTime={at}
                className={cn(
                  'col-start-1 row-start-1 tabular-nums',
                  !!actions &&
                    'transition-opacity duration-100 ease-out group-hover/row:opacity-0 group-has-focus-visible/row:opacity-0 pointer-coarse:opacity-100',
                )}
              >
                {shortTimeAgo(at)}
              </time>
            )}
            {actions && (
              <span className="relative z-10 col-start-1 row-start-1 flex opacity-0 transition-opacity duration-100 ease-out group-hover/row:opacity-100 group-has-focus-visible/row:opacity-100 pointer-coarse:opacity-100">
                {actions}
              </span>
            )}
          </span>
        </div>
        <Link
          to="/inbox/$key"
          params={{ key: issue.key }}
          search={true}
          hash={hash}
          onPointerEnter={() => preloadIssue(issue.number)}
          onFocus={() => preloadIssue(issue.number)}
          aria-current={open ? 'page' : undefined}
          className="flex min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {dot && <span className="sr-only">Unread:</span>}
          {issue.status && (
            <>
              <StatusIcon status={issue.status} />
              <span className="sr-only">{statusLabels[issue.status]}</span>
            </>
          )}
          <span className="sr-only">{issue.key}</span>
          <span className={cn('truncate text-fg', strong && 'font-medium')}>{issue.title}</span>
        </Link>
        {/* The first letter: a change reads "changed the status", its name being on the first line. */}
        <p className="line-clamp-2 text-sm wrap-anywhere text-fg-muted first-letter:uppercase">{preview}</p>
      </div>
    </li>
  )
}
