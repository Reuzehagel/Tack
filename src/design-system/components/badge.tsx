import type { Placed } from '../placed'
import { cn } from '../cn'

const tones = {
  neutral: 'bg-sunken text-fg-muted',
  accent: 'bg-accent-subtle text-fg-accent',
  danger: 'bg-danger-subtle text-fg-danger',
  warning: 'bg-warning-subtle text-fg-warning',
  success: 'bg-success-subtle text-fg-success',
}

export type BadgeProps = Placed<'span'> & {
  tone?: keyof typeof tones
}

export default function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      {...props}
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-sm font-medium whitespace-nowrap [&_svg]:size-4',
        tones[tone],
        className,
      )}
    />
  )
}
