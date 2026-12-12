import {
  SegmentedControl as SegmentedControlBase,
  SegmentedControlIndicator,
  SegmentedControlItem as SegmentedControlItemBase,
} from '@ui-sdk/react/segmented-control'
import { type ReactNode, useState } from 'react'
import type { Placed } from '../placed'
import { cn } from '../cn'

export function SegmentedControl({
  className,
  children,
  onValueChange,
  ...props
}: Omit<Placed<typeof SegmentedControlBase>, 'children'> & { children: ReactNode }) {
  // The indicator is measured some frames after it mounts, so it would slide in from the left on every page that renders one: slide only once someone picks.
  const [picked, setPicked] = useState(false)
  return (
    <SegmentedControlBase
      {...props}
      onValueChange={(...args: Parameters<NonNullable<typeof onValueChange>>) => {
        setPicked(true)
        onValueChange?.(...args)
      }}
      className={cn('relative inline-flex h-7 shrink-0 items-center gap-0.5 rounded-lg bg-sunken p-0.5', className)}
    >
      <SegmentedControlIndicator
        className={cn(
          'absolute top-(--segmented-control-indicator-top) left-0 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) translate-x-(--segmented-control-indicator-left) rounded-md bg-control shadow-sm not-data-visible:invisible',
          picked && 'duration-400 ease-spring motion-safe:transition-[translate,width]',
        )}
      />
      {children}
    </SegmentedControlBase>
  )
}

export function SegmentedControlItem({ className, ...props }: Placed<typeof SegmentedControlItemBase>) {
  return (
    <SegmentedControlItemBase
      {...props}
      className={cn(
        'relative inline-flex h-6 cursor-default items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-fg-muted transition-colors duration-100 ease-out select-none hover:text-fg data-checked:text-fg data-disabled:opacity-50 [&_svg]:size-3.5',
        className,
      )}
    />
  )
}
