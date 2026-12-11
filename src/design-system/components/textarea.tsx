import { Textarea as TextareaBase } from '@ui-sdk/react/textarea'
import type { Placed } from '../placed'
import { cn } from '../cn'

export type TextareaProps = Placed<typeof TextareaBase>

export default function Textarea({ className, ...props }: TextareaProps) {
  return (
    <TextareaBase
      {...props}
      className={cn(
        'field-sizing-content min-h-16 min-w-0 resize-none rounded-lg bg-control px-2.5 py-1.5 text-base text-fg shadow-sm placeholder:text-fg-muted aria-invalid:ring-1 aria-invalid:ring-danger data-disabled:opacity-50',
        className,
      )}
    />
  )
}
