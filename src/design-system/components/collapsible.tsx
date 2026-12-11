import { ChevronRightIcon } from '@heroicons/react/16/solid'
import { CollapsibleTrigger as CollapsibleTriggerBase } from '@ui-sdk/react/collapsible'
import type { ReactNode } from 'react'
import type { Placed } from '../placed'
import { cn } from '../cn'

export { Collapsible, CollapsiblePanel } from '@ui-sdk/react/collapsible'

// Toggles are frequent, so the panel opens and closes instantly; only the chevron turns.
export function CollapsibleTrigger({
  className,
  children,
  ...props
}: Omit<Placed<typeof CollapsibleTriggerBase>, 'children'> & { children: ReactNode }) {
  return (
    <CollapsibleTriggerBase
      {...props}
      className={cn('group flex min-w-0 cursor-default items-center gap-2 rounded-sm text-left select-none', className)}
    >
      <ChevronRightIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-fg-subtle duration-150 ease-out group-data-open:rotate-90 motion-safe:transition-transform"
      />
      {children}
    </CollapsibleTriggerBase>
  )
}
