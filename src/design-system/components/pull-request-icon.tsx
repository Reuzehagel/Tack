import { cn } from '@/design-system/cn'

const colors = { open: 'text-fg-success', merged: 'text-status-done', closed: 'text-fg-danger' }

// GitHub's pull request mark, in its state's color: open green, merged indigo, closed red. Decorative: the text beside
// it names the state.
// Without a state it takes the color around it, like a Heroicon: the Reviews entry in the sidebar.
export default function PullRequestIcon({ state, className }: { state?: keyof typeof colors; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn('size-4 shrink-0', state && colors[state], className)}
    >
      <circle cx="4.5" cy="3.5" r="1.75" />
      <circle cx="4.5" cy="12.5" r="1.75" />
      <circle cx="11.5" cy="12.5" r="1.75" />
      <path d="M4.5 5.25v5.5M11.5 10.75V6.5a2 2 0 0 0-2-2H7.5M9 3 7.5 4.5 9 6" />
    </svg>
  )
}
