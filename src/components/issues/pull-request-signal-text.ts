import type { PullRequest } from '@/data/pull-requests'

const checkWords = { passing: 'checks passing', running: 'checks running', failing: 'checks failing' }
const reviewWords = { approved: 'approved', changes_requested: 'changes requested' }

// An open pull request's signals in words, for a tooltip: "draft, approved, checks failing". Empty when it's closed or
// has none.
export function signalText(pr: PullRequest) {
  if (pr.state !== 'open') return ''
  return [pr.draft && 'draft', pr.review && reviewWords[pr.review], pr.checks && checkWords[pr.checks]].filter(Boolean).join(', ')
}
