import { ChatBubbleLeftIcon, CheckBadgeIcon, ExclamationCircleIcon } from '@heroicons/react/16/solid'
import type { PullRequest } from '@/data/pull-requests'

// Each state's name, for the screen reader text and tooltips beside its icon.
export const pullRequestStates: Record<PullRequest['state'], string> = { open: 'Open', merged: 'Merged', closed: 'Closed' }

// A review's state as an icon and its name, for a pull request's signal and each reviewer's row.
export const reviewStates = {
  approved: { label: 'Approved', Icon: CheckBadgeIcon, color: 'text-fg-success' },
  changes_requested: { label: 'Changes requested', Icon: ExclamationCircleIcon, color: 'text-fg-danger' },
  commented: { label: 'Commented', Icon: ChatBubbleLeftIcon, color: 'text-fg-muted' },
}

// An open pull request's signals in words, for a tooltip: "draft, approved, checks failing". Empty when it's closed or
// has none.
export function signalText(pr: PullRequest) {
  if (pr.state !== 'open') return ''
  return [pr.draft && 'draft', pr.review && reviewStates[pr.review].label.toLowerCase(), pr.checks && `checks ${pr.checks}`]
    .filter(Boolean)
    .join(', ')
}
