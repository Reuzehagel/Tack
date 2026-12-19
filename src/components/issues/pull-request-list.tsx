import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useIssues } from '@/data/issues'
import { useOpenQuestions, waitingOn } from '@/data/questions'
import type { ListedPullRequest } from '@/data/github'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import EmptyState from '@/design-system/components/empty-state'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import PersonAvatar from './person-avatar'
import { signalText } from './pull-request-signal-text'
import PullRequestSignals from './pull-request-signals'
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

// Pull requests by what they wait on, each opening on GitHub, with the issues it mentions and who opened it: their Tack
// picture once they've linked their GitHub account, else their GitHub name.
export default function PullRequestList({ pullRequests, empty }: { pullRequests: ListedPullRequest[] | undefined; empty: ReactNode }) {
  const issues = useIssues()
  const questions = useOpenQuestions()
  const held = (pr: ListedPullRequest) => pr.issues.some((number) => waitingOn(questions, number).length > 0)
  if (!pullRequests) return null
  if (!pullRequests.length) return <EmptyState>{empty}</EmptyState>
  return (
    <div className="flex flex-col gap-3 p-2">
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
                    className="relative flex h-9 items-center gap-2 rounded-md px-2 hover:bg-hover before:absolute before:inset-x-0 before:-inset-y-px"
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
                    {pr.issues.map((number) => {
                      const issue = issues.find((one) => one.number === number)
                      return (
                        issue && (
                          <Link
                            key={number}
                            to="/issues/$key"
                            params={{ key: issue.key }}
                            className="relative z-10 shrink-0 text-sm text-fg-muted tabular-nums hover:text-fg max-sm:hidden"
                          >
                            {issue.key}
                          </Link>
                        )
                      )
                    })}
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
                    <span className="w-36 shrink-0 truncate text-right text-sm text-fg-muted max-md:hidden">{pr.repo}</span>
                    <Tooltip type="label">
                      <TooltipTrigger render={<span className="relative z-10 flex w-24 shrink-0 justify-end max-sm:hidden" />}>
                        {pr.authorId ? <PersonAvatar id={pr.authorId} /> : <span className="truncate text-sm text-fg-muted">{pr.author}</span>}
                      </TooltipTrigger>
                      <TooltipContent>Opened by {pr.author}</TooltipContent>
                    </Tooltip>
                    <span className="w-16 shrink-0 text-right text-sm text-fg-muted tabular-nums">{timeAgo(pr.updatedAt)}</span>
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
