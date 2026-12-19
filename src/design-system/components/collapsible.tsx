import { ChevronRightIcon } from '@heroicons/react/16/solid'
import { CollapsiblePanel as CollapsiblePanelBase, CollapsibleTrigger as CollapsibleTriggerBase } from '@ui-sdk/react/collapsible'
import type { ReactNode } from 'react'
import type { Placed } from '../placed'
import { cn } from '../cn'

export { Collapsible } from '@ui-sdk/react/collapsible'

// chevron: start, before the label like a group band's; end, after it, for a summary whose own icon leads its row.
export function CollapsibleTrigger({
  className,
  children,
  chevron = 'start',
  ...props
}: Omit<Placed<typeof CollapsibleTriggerBase>, 'children'> & { children: ReactNode; chevron?: 'start' | 'end' }) {
  const mark = (
    <span
      data-slot="collapsible-chevron"
      className="-m-1 flex size-5.5 shrink-0 items-center justify-center text-fg-subtle transition-colors duration-100 ease-out hover:text-fg"
    >
      <ChevronRightIcon aria-hidden="true" className="size-3.5 duration-150 ease-out group-data-open:rotate-90 motion-safe:transition-transform" />
    </span>
  )
  return (
    <CollapsibleTriggerBase
      {...props}
      className={cn('group flex min-w-0 cursor-default items-center gap-2 rounded-sm text-left select-none', className)}
    >
      {chevron === 'start' && mark}
      {children}
      {chevron === 'end' && mark}
    </CollapsibleTriggerBase>
  )
}

// ui-sdk measures the content into --collapsible-panel-height and skips the animation on first paint.
// Overflow is clipped, so focus rings inside the panel draw inset. Reduced motion keeps only the fade.
export function CollapsiblePanel({ className, ...props }: Placed<typeof CollapsiblePanelBase>) {
  return (
    <CollapsiblePanelBase
      {...props}
      className={cn(
        'h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-250 ease-out data-ending-style:opacity-0 data-ending-style:duration-200 data-starting-style:opacity-0 motion-safe:data-ending-style:h-0 motion-safe:data-starting-style:h-0',
        className,
      )}
    />
  )
}
