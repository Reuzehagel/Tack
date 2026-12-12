import { useId } from 'react'
import { cn } from '@/design-system/cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import type { Issue } from '@/data/issues'
import { type PullRequest, usePullRequests } from '@/data/pull-requests'

const states: Record<PullRequest['state'], { label: string; color: string }> = {
  open: { label: 'Open', color: 'text-fg-success' },
  merged: { label: 'Merged', color: 'text-status-done' },
  closed: { label: 'Closed', color: 'text-fg-danger' },
}

// GitHub's pull request mark, in its state's color.
const PullRequestIcon = ({ state }: { state: PullRequest['state'] }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={cn('size-4 shrink-0', states[state].color)}
  >
    <circle cx="4.5" cy="3.5" r="1.75" />
    <circle cx="4.5" cy="12.5" r="1.75" />
    <circle cx="11.5" cy="12.5" r="1.75" />
    <path d="M4.5 5.25v5.5M11.5 10.75V6.5a2 2 0 0 0-2-2H7.5M9 3 7.5 4.5 9 6" />
  </svg>
)

// The pull requests on GitHub that mention the issue's key, each opening on GitHub. Shows nothing until there's one:
// they come from the webhook, not from Tack.
export default function PullRequests({ issue }: { issue: Issue }) {
  const pullRequests = usePullRequests(issue.number, issue.updatedAt)
  const heading = useId()
  if (!pullRequests?.length) return null
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-1.5">
      <h2 id={heading} className="text-sm text-fg-muted">
        Pull requests
      </h2>
      <ul className="-mx-2 flex flex-col">
        {pullRequests.map((pr) => (
          <li key={`${pr.repo}#${pr.number}`}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <a
                    href={pr.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-7 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
                  />
                }
              >
                <PullRequestIcon state={pr.state} />
                <span className="sr-only">{states[pr.state].label}:</span>
                <span className="shrink-0 text-sm text-fg-muted tabular-nums">#{pr.number}</span>
                <span className="truncate">{pr.title}</span>
              </TooltipTrigger>
              <TooltipContent>
                {states[pr.state].label} · {pr.repo}#{pr.number} by {pr.author}
              </TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    </section>
  )
}
