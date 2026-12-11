import type { Priority } from '@/data/issues'

const bars: Record<Priority, number> = { none: 0, low: 1, medium: 2, high: 3, urgent: 3 }

export default function PriorityIcon({ priority }: { priority: Priority }) {
  if (priority === 'urgent') {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 text-fg-danger">
        <rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="currentColor" />
        <path d="M8 4.5v4.2" stroke="var(--color-panel)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="8" cy="11.2" r="1" fill="var(--color-panel)" />
      </svg>
    )
  }
  if (priority === 'none') {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 text-fg-subtle">
        {[2, 6.5, 11].map((x) => (
          <rect key={x} x={x} y="7.25" width="3" height="1.5" rx="0.75" fill="currentColor" />
        ))}
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 shrink-0 text-fg-muted">
      {[6, 9, 12].map((height, index) => (
        <rect
          key={height}
          x={2 + index * 4.5}
          y={14 - height}
          width="3"
          height={height}
          rx="1"
          fill="currentColor"
          fillOpacity={index < bars[priority] ? 1 : 0.3}
        />
      ))}
    </svg>
  )
}
