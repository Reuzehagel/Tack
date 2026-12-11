import { cn } from '@/design-system/cn'
import Badge from '@/design-system/components/badge'
import { labelColor } from './options'

export default function IssueLabel({ name }: { name: string }) {
  return (
    <Badge>
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', labelColor(name))} />
      {name}
    </Badge>
  )
}
