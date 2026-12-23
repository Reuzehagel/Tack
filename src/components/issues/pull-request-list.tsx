import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { type Issue, useIssues } from '@/data/issues'
import { useOpenQuestions, waitingOn } from '@/data/questions'
import type { ListedPullRequest } from '@/data/github'
import { cn } from '@/design-system/cn'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import EmptyState from '@/design-system/components/empty-state'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import PersonAvatar from './person-avatar'
import PullRequestSignals from './pull-request-signals'
import { signalText } from './pull-request-states'
import { WaitingOnChip } from './waiting-on'

// Ready to merge: open, not a draft, approved, no check failing or still running, and not held (an issue it names waits
// on an answer to a blocking question: Tack's own merge gate).
const ready = (pr: ListedPullRequest, held: boolean) =>
  pr.state === 'open' && !pr.draft && pr.review === 'approved' && (pr.checks === null || pr.checks === 'passing') && !held

// The groups, in order; merged and closed start folded, since they're done with.
const groups: { id: string; label: string; icon: ReactNode; open: boolean; holds: (pr: ListedPullRequest, held: boolean) => boolean }[] = [
  { id: 'ready', label: 'Ready to merge', icon: <PullRequestIcon state="open" />, open: true, holds: ready },
  { id: 'open', label: 'Open', icon: <PullRequestIcon state="open" />, open: true, holds: (pr, held) => pr.state === 'open' && !ready(pr, held) },
  { id: 'merged', label: 'Merged', icon: <PullRequestIcon state="merged" />, open: false, holds: (pr) => pr.state === 'merged' },
  { id: 'closed', label: 'Closed', icon: <PullRequestIcon state="closed" />, open: false, holds: (pr) => pr.state === 'closed' },
]

// The first two issues a pull request mentions, then how many more: one that fixes a batch names a dozen.
function MentionedIssues({ issues }: { issues: Issue[] }) {
  const more = issues.slice(2)
  return (
    <span className="flex shrink-0 gap-2 text-sm text-fg-muted tabular-nums @max-md:hidden">
      {issues.slice(0, 2).map((issue, index) => (
        <Link
          key={issue.number}
          to="/issues/$key"
          params={{ key: issue.key }}
          className={cn('relative z-10 hover:text-fg', index > 0 && '@max-2xl:hidden')}
        >
          {issue.key}
        </Link>
      ))}
      {more.length > 0 && (
        <Tooltip type="label">
          <TooltipTrigger render={<span className="relative z-10 @max-2xl:hidden" />}>+{more.length}</TooltipTrigger>
          <TooltipContent>{more.map((issue) => issue.key).join(', ')}</TooltipContent>
        </Tooltip>
      )}
    </span>
  )
}

// Pull requests by what they wait on, each opening on GitHub, with the issues it mentions and who opened it: their Tack
// picture once they've linked their GitHub account, else their GitHub name.
export default function PullRequestList({ pullRequests, empty }: { pullRequests: ListedPullRequest[] | undefined; empty: ReactNode }) {
  const issues = useIssues()
  const questions = useOpenQuestions()
  const held = (pr: ListedPullRequest) => pr.issues.some((number) => waitingOn(questions, number).length > 0)
  if (!pullRequests) return null
  if (!pullRequests.length) return <EmptyState>{empty}</EmptyState>
  return (
    // A container: a row drops its least needed parts by the list's own width, so the title keeps its room.
    <div className="@container flex flex-col gap-3 p-2">
      {groups.map((group) => {
        const rows = pullRequests.filter((pr) => group.holds(pr, held(pr)))
        if (!rows.length) return null
        return (
          <Collapsible key={group.id} defaultOpen={group.open}>
            <h2 className="flex h-9 items-center rounded-md bg-sunken pr-1.5 pl-2 text-sm font-medium text-balance text-fg">
              <CollapsibleTrigger className="flex-1">
                {group.icon}
                {group.label}
                <span className="font-normal text-fg-muted tabular-nums">{rows.length}</span>
              </CollapsibleTrigger>
            </h2>
            <CollapsiblePanel>
              <ul className="flex flex-col gap-0.5 pt-1">
                {rows.map((pr) => (
                  <li
                    key={`${pr.repo}#${pr.number}`}
                    className="relative flex h-9 items-center gap-2 rounded-md px-2 hover:bg-hover before:absolute before:inset-x-0 before:-inset-y-px @max-md:[&_[data-signal]~[data-signal]]:hidden"
                  >
                    <PullRequestIcon state={pr.state} />
                    <span className="w-12 shrink-0 text-sm text-fg-muted tabular-nums">#{pr.number}</span>
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate text-fg after:absolute after:inset-x-0 after:-inset-y-px"
                    >
                      {pr.title}
                    </a>
                    <MentionedIssues issues={pr.issues.flatMap((number) => issues.find((one) => one.number === number) ?? [])} />
                    {pr.state === 'open' && pr.issues.map((number) => <WaitingOnChip key={number} issue={number} words />)}
                    {/* Ready to merge already says approved and passing; elsewhere the icons get their names on hover. */}
                    {group.id !== 'ready' && signalText(pr) && (
                      <Tooltip type="label">
                        <TooltipTrigger render={<span className="relative z-10 flex shrink-0" />}>
                          <PullRequestSignals pr={pr} />
                        </TooltipTrigger>
                        <TooltipContent>{signalText(pr).replace(/^./, (first) => first.toUpperCase())}</TooltipContent>
                      </Tooltip>
                    )}
                    <span className="w-36 shrink-0 truncate text-right text-sm text-fg-muted @max-4xl:hidden">{pr.repo}</span>
                    <Tooltip type="label">
                      <TooltipTrigger render={<span className="relative z-10 flex w-24 shrink-0 justify-end @max-xl:hidden" />}>
                        {pr.authorId ? <PersonAvatar id={pr.authorId} /> : <span className="truncate text-sm text-fg-muted">{pr.author}</span>}
                      </TooltipTrigger>
                      <TooltipContent>Opened by {pr.author}</TooltipContent>
                    </Tooltip>
                    <span className="w-16 shrink-0 text-right text-sm text-fg-muted tabular-nums @max-xs:hidden">{timeAgo(pr.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </CollapsiblePanel>
          </Collapsible>
        )
      })}
    </div>
  )
}
