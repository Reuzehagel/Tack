import { HoverCardContent as HoverCardContentBase } from '@ui-sdk/react/hover-card'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { popupScroll, popupWithEnter } from '../styles'

export { HoverCard, HoverCardTrigger } from '@ui-sdk/react/hover-card'

export function HoverCardContent({ className, sideOffset = 6, ...props }: Placed<typeof HoverCardContentBase>) {
  return <HoverCardContentBase {...props} sideOffset={sideOffset} className={cn(popupWithEnter, popupScroll, 'w-72 p-3', className)} />
}
