import { MeterIndicator, MeterTrack, MeterValue, Meter as MeterBase } from '@ui-sdk/react/meter'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type MeterProps = Omit<Placed<'div'>, 'children'> & {
  // Names it for screen readers, which read `detail` after the percentage.
  label: string
  // A whole percentage, 0 to 100.
  value: number
  detail: string
  showDetail?: boolean
}

// A thin bar with its percentage after it, and what that counts when there's room (`showDetail`).
export default function Meter({ label, value, detail, showDetail = false, className, ...props }: MeterProps) {
  return (
    <MeterBase
      {...props}
      aria-label={label}
      value={value}
      getValueLabel={(_, { formatted }) => `${formatted}, ${detail}`}
      className={cn('flex items-center gap-2 text-sm text-fg-muted', className)}
    >
      <MeterTrack className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-edge-strong">
        <MeterIndicator className="h-full rounded-full bg-accent" />
      </MeterTrack>
      <MeterValue className="min-w-9 shrink-0 text-end tabular-nums" />
      {showDetail && (
        <span aria-hidden="true" className="shrink-0 tabular-nums">
          {detail}
        </span>
      )}
    </MeterBase>
  )
}
