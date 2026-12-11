import { Separator as SeparatorBase } from '@ui-sdk/react/separator'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type SeparatorProps = Placed<typeof SeparatorBase>

export default function Separator({ className, ...props }: SeparatorProps) {
  return (
    <SeparatorBase
      {...props}
      className={cn(
        'shrink-0 self-stretch bg-edge data-[orientation=horizontal]:h-px data-[orientation=vertical]:w-px',
        className,
      )}
    />
  )
}
