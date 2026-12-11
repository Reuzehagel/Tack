import { Textarea as TextareaBase } from '@ui-sdk/react/textarea'
import type { Placed } from '../placed'
import { cn } from '../cn'

const variants = {
  // A boxed field, for forms.
  field: 'min-h-16 rounded-lg bg-control px-2.5 py-1.5 text-touch shadow-sm sm:text-base',
  // A title that reads as plain text, edited in place: the caret alone shows focus, with no ring.
  // The negative margin keeps it aligned with its column.
  heading: '-mx-2 rounded-md px-2 py-0.5 text-2xl font-semibold outline-none',
  // Bare text inside a surface that already frames it, like a comment box: the caret alone shows focus.
  plain: 'min-h-10 px-3 pt-2.5 pb-1 text-touch outline-none sm:text-base',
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
