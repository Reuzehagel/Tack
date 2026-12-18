import { cn } from '@/design-system/cn'
import Badge from '@/design-system/components/badge'
import { useLabelColor } from './options'

export default function IssueLabel({ name }: { name: string }) {
  const labelColor = useLabelColor()
  return (
    // A name up to 40 characters is wider than a board column on a phone: it ends in an ellipsis there.
    <Badge className="max-w-full">
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', labelColor(name))} />
      <span className="truncate">{name}</span>
    </Badge>
  )
}
