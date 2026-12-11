import {
  PopoverContent as PopoverContentBase,
  PopoverDescription as PopoverDescriptionBase,
  PopoverTitle as PopoverTitleBase,
} from '@ui-sdk/react/popover'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { popupWithEnter } from '../styles'

export { Popover, PopoverClose, PopoverTrigger } from '@ui-sdk/react/popover'

export function PopoverContent({ className, sideOffset = 4, ...props }: Placed<typeof PopoverContentBase>) {
  return <PopoverContentBase {...props} sideOffset={sideOffset} className={cn(popupWithEnter, 'w-72 p-3', className)} />
}

export function PopoverTitle({ className, ...props }: Placed<typeof PopoverTitleBase>) {
  return <PopoverTitleBase {...props} className={cn('text-base font-medium text-fg', className)} />
}

export function PopoverDescription({ className, ...props }: Placed<typeof PopoverDescriptionBase>) {
  return <PopoverDescriptionBase {...props} className={cn('text-base text-fg-muted', className)} />
}
