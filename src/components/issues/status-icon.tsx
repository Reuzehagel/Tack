import { cn } from '@/design-system/cn'
import type { Status } from '@/data/issues'

const colors: Record<Status, string> = {
  backlog: 'text-fg-subtle',
  todo: 'text-fg-muted',
  'in-progress': 'text-status-started',
  'in-review': 'text-status-review',
  done: 'text-status-done',
  canceled: 'text-fg-subtle',
}

export default function StatusIcon({ status }: { status: Status }) {
  const filled = status === 'done' || status === 'canceled'
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" className={cn('size-4 shrink-0', colors[status])}>
      <circle
        cx="8"
        cy="8"
        r="6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={status === 'backlog' ? '2 2.2' : undefined}
        fill={filled ? 'currentColor' : 'none'}
      />
      {status === 'in-progress' && <path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" />}
      {status === 'in-review' && <path d="M8 4a4 4 0 1 1-4 4h4z" fill="currentColor" />}
      {status === 'done' && (
        <path d="m5.5 8.2 1.7 1.7 3.3-3.6" stroke="var(--color-knob)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {status === 'canceled' && (
        <path d="m6 6 4 4m0-4-4 4" stroke="var(--color-knob)" strokeWidth="1.5" strokeLinecap="round" />
      )}
    </svg>
  )
}
