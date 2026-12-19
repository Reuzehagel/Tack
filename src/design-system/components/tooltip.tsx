import { TooltipContent as TooltipContentBase, TooltipShortcut as TooltipShortcutBase } from '@ui-sdk/react/tooltip'
import type { Placed } from '../placed'
import { cn } from '../cn'

export { Tooltip, TooltipTrigger } from '@ui-sdk/react/tooltip'

export function TooltipContent({ className, sideOffset = 6, ...props }: Placed<typeof TooltipContentBase>) {
  return (
    <TooltipContentBase
      {...props}
      sideOffset={sideOffset}
      className={cn(
        'flex items-center gap-2 rounded-lg bg-inverted px-2 py-1 text-start text-sm font-medium text-fg-inverted shadow-md transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:opacity-0',
        className,
      )}
    />
  )
}

export function TooltipShortcut({ className, ...props }: Placed<typeof TooltipShortcutBase>) {
  return <TooltipShortcutBase {...props} className={cn('font-normal text-fg-inverted-muted', className)} />
}
