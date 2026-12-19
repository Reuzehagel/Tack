import type { PullRequest } from '@/data/pull-requests'
import Badge from '@/design-system/components/badge'
import { cn } from '@/design-system/cn'
import { checkStates } from './check-states'
import { reviewStates } from './review-states'

// What an open pull request is waiting on: still a draft, its review, and the checks on its head commit (unless
// `checks` is false, where a checks bar says it instead). A merged or closed one shows none of them. The icons name
// themselves to screen readers; `signalText` says the same in words.
export default function PullRequestSignals({ pr, checks = true, className }: { pr: PullRequest; checks?: boolean; className?: string }) {
  if (pr.state !== 'open') return null
  const review = pr.review && reviewStates[pr.review]
  const check = checks && pr.checks && { ...checkStates[pr.checks], label: `Checks ${pr.checks}` }
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5', className)}>
      {pr.draft && <Badge>Draft</Badge>}
      {[review, check].map(
        (signal) =>
          signal && (
            <span key={signal.label} className={cn('flex', signal.color)}>
              <signal.Icon aria-hidden="true" className="size-4" />
              <span className="sr-only">{signal.label}</span>
            </span>
          ),
      )}
    </span>
  )
}
