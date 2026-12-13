import { Tabs as TabsBase, TabsList as TabsListBase, TabsPanel as TabsPanelBase, TabsTab as TabsTabBase } from '@ui-sdk/react/tabs'
import type { Placed } from '../placed'
import { cn } from '../cn'
import { navRow } from '../styles'

// Pages of one surface with a nav beside them, like the preferences dialog's. The tabs read like NavItem rows (navRow).
export function Tabs({ className, ...props }: Placed<typeof TabsBase>) {
  return <TabsBase {...props} className={className} />
}

export function TabsList({ className, ...props }: Placed<typeof TabsListBase>) {
  return <TabsListBase {...props} className={cn('flex gap-0.5 data-[orientation=vertical]:flex-col', className)} />
}

export function TabsTab({ className, ...props }: Placed<typeof TabsTabBase>) {
  return <TabsTabBase {...props} className={cn(navRow, 'data-selected:bg-selected data-selected:text-fg', className)} />
}

export function TabsPanel({ className, ...props }: Placed<typeof TabsPanelBase>) {
  return <TabsPanelBase {...props} className={cn('outline-ring focus-visible:outline-2', className)} />
}
