import { DocumentTextIcon } from '@heroicons/react/16/solid'
import { cn } from '@/design-system/cn'
import type { Document } from '@/data/documents'
import { colorClass, documentIcons } from './document-icons'

// A document's own icon in its own color. An icon name this list doesn't know shows as the plain page.
export default function DocumentIcon({ document, className }: { document: Pick<Document, 'icon' | 'color'>; className?: string }) {
  const Icon = (document.icon && documentIcons[document.icon]) || DocumentTextIcon
  return <Icon aria-hidden="true" className={cn('shrink-0', colorClass(document.color), className)} />
}
