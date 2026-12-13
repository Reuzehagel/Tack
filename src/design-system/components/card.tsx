import type { Placed } from '../placed'
import { cn } from '../cn'

// card: a content block on the canvas. panel: the app's main surface beside the sidebar, with tighter corners.
// raised: a block that stands up from the panel itself, like a comment: a deeper shadow so it shows on white, and a
// lighter surface so it shows in dark mode, where shadows barely do.
const variants = {
  card: 'rounded-3xl',
  panel: 'rounded-lg',
  raised: 'rounded-lg bg-raised shadow-md ring-1 ring-edge',
}

const paddings = {
  none: '',
  md: 'p-4',
  lg: 'p-6',
}

export type CardProps = Placed<'div'> & {
  variant?: keyof typeof variants
  padding?: keyof typeof paddings
}

export default function Card({ variant = 'card', padding = 'md', className, ...props }: CardProps) {
  return <div {...props} className={cn('bg-panel text-fg shadow-sm', variants[variant], paddings[padding], className)} />
}
