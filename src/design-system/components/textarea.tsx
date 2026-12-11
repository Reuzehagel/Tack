import { Textarea as TextareaBase } from '@ui-sdk/react/textarea'
import type { Placed } from '../placed'
import { cn } from '../cn'

const variants = {
  // A boxed field, for forms.
  field: 'min-h-16 rounded-lg bg-control px-2.5 py-1.5 text-touch shadow-sm sm:text-base',
  // A page title that reads as text until hovered, for editing in place; the negative margin keeps it aligned with its column.
  heading: '-mx-2 rounded-md px-2 py-0.5 text-2xl font-semibold hover:bg-hover',
}

export type TextareaProps = Placed<typeof TextareaBase> & {
  variant?: keyof typeof variants
}

export default function Textarea({ variant = 'field', className, ...props }: TextareaProps) {
  return (
    <TextareaBase
      {...props}
      className={cn(
        'field-sizing-content min-w-0 resize-none text-fg transition-colors duration-100 ease-out placeholder:text-fg-muted aria-invalid:ring-1 aria-invalid:ring-danger data-disabled:opacity-50',
        variants[variant],
        className,
      )}
    />
  )
}
