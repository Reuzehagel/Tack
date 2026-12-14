import type { PullRequest } from '@/data/pull-requests'

// Each state's name, for the screen reader text and tooltips beside its icon.
export const pullRequestStates: Record<PullRequest['state'], { label: string }> = {
  open: { label: 'Open' },
  merged: { label: 'Merged' },
  closed: { label: 'Closed' },
}
