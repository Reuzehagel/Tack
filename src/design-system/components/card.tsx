import type { Placed } from '../placed'
import { cn } from '../cn'

const paddings = {
  none: '',
  md: 'p-4',
  lg: 'p-6',
}

export type CardProps = Placed<'div'> & { padding?: keyof typeof paddings }

export default function Card({ padding = 'md', className, ...props }: CardProps) {
  return <div {...props} className={cn('rounded-3xl bg-panel text-fg shadow-sm', paddings[padding], className)} />
}
