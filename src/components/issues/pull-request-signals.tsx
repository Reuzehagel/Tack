import { CheckBadgeIcon, CheckCircleIcon, ClockIcon, ExclamationCircleIcon, XCircleIcon } from '@heroicons/react/16/solid'
import type { PullRequest } from '@/data/pull-requests'
import Badge from '@/design-system/components/badge'
import { cn } from '@/design-system/cn'

const checks = {
  passing: { label: 'Checks passing', Icon: CheckCircleIcon, color: 'text-fg-success' },
  running: { label: 'Checks running', Icon: ClockIcon, color: 'text-fg-warning' },
  failing: { label: 'Checks failing', Icon: XCircleIcon, color: 'text-fg-danger' },
}
const reviews = {
  approved: { label: 'Approved', Icon: CheckBadgeIcon, color: 'text-fg-success' },
  changes_requested: { label: 'Changes requested', Icon: ExclamationCircleIcon, color: 'text-fg-danger' },
}

// What an open pull request is waiting on: still a draft, its review, and the checks on its head commit. A merged or
// closed one shows none of them. The icons name themselves to screen readers; `signalText` says the same in words.
export default function PullRequestSignals({ pr, className }: { pr: PullRequest; className?: string }) {
  if (pr.state !== 'open') return null
  const review = pr.review && reviews[pr.review]
  const check = pr.checks && checks[pr.checks]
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
