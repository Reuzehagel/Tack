import type { Placed } from '../placed'
import { cn } from '../cn'

export type KbdProps = Placed<'kbd'>

// Hidden on touch screens, where there's no keyboard to press it on.
export default function Kbd({ className, ...props }: KbdProps) {
  return (
    <kbd
      {...props}
      className={cn(
        'inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-sm bg-sunken px-1 font-sans text-xs font-medium text-fg-muted shadow-xs pointer-coarse:hidden',
        className,
      )}
    />
  )
}
