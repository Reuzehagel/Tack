import { Input as InputBase } from '@ui-sdk/react/input'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type InputProps = Placed<typeof InputBase>

export default function Input({ className, ...props }: InputProps) {
  return (
    <InputBase
      {...props}
      className={cn(
        'h-7 min-w-0 rounded-lg bg-control px-2.5 text-touch text-fg sm:text-base shadow-sm ring-1 ring-edge-control placeholder:text-fg-muted aria-invalid:ring-1 aria-invalid:ring-danger data-disabled:opacity-50',
        className,
      )}
    />
  )
}
