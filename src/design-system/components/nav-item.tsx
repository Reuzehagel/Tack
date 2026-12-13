import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '../cn'
import { navRow } from '../styles'

// A side nav's link to a page: a 16px icon, the label, an optional muted `detail` (a project's key) and a count at the
// end, so every label starts in one column. Selected while its page shows.
export default function NavItem({
  icon,
  label,
  detail,
  count,
  className,
  ...link
}: LinkProps & { icon: ReactNode; label: string; detail?: string; count?: number; className?: string }) {
  return (
    <Link {...link} className={cn(navRow, 'data-[status=active]:bg-selected data-[status=active]:text-fg', className)}>
      {icon}
      <span className="truncate">{label}</span>
      {detail && <span className="shrink-0 text-sm text-fg-muted">{detail}</span>}
      {count !== undefined && <span className="ml-auto text-sm text-fg-muted tabular-nums">{count}</span>}
    </Link>
  )
}
