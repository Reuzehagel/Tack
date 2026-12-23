import {
  PopoverContent as PopoverContentBase,
  PopoverDescription as PopoverDescriptionBase,
  PopoverTitle as PopoverTitleBase,
} from '@ui-sdk/react/popover'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { popupScroll, popupWithEnter } from '../styles'

export { Popover, PopoverClose, PopoverTrigger } from '@ui-sdk/react/popover'

// withdrawn: while something is dragged out of the popover, it's invisible and the pointer reaches what's under it, but
// it stays mounted, since a finger's drag ends when the element it started on goes.
export function PopoverContent({
  className,
  sideOffset = 4,
  withdrawn = false,
  ...props
}: Placed<typeof PopoverContentBase> & { withdrawn?: boolean }) {
  return (
    <PopoverContentBase
      {...props}
      sideOffset={sideOffset}
      className={cn(popupWithEnter, popupScroll, 'w-72 p-3', withdrawn && 'pointer-events-none opacity-0', className)}
    />
  )
}

export function PopoverTitle({ className, ...props }: Placed<typeof PopoverTitleBase>) {
  return <PopoverTitleBase {...props} className={cn('text-base font-medium text-fg', className)} />
}

export function PopoverDescription({ className, ...props }: Placed<typeof PopoverDescriptionBase>) {
  return <PopoverDescriptionBase {...props} className={cn('text-base text-fg-muted', className)} />
}
