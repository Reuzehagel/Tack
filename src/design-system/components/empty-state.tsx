import type { ReactNode } from 'react'
import { cn } from '../cn'

// A page's or a list's message where its content would be: nothing yet, nothing matches, or it couldn't load.
export default function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('px-4 py-12 text-center text-pretty text-fg-muted', className)}>{children}</p>
}
