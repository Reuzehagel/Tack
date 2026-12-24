import { ChevronLeftIcon } from '@heroicons/react/16/solid'
import type { LinkProps } from '@tanstack/react-router'
import { type ReactNode, useId } from 'react'
import { cn } from '@/design-system/cn'
import NavItem from '@/design-system/components/nav-item'
import { type Destination, developerPages, workspacePages, yourPages } from './destinations'

function Group({ label, pages }: { label: string; pages: Destination[] }) {
  const heading = useId()
  return (
    <nav aria-labelledby={heading} className="flex flex-col gap-0.5">
      <h2 id={heading} className="pl-2 text-sm text-fg-muted">
        {label}
      </h2>
      {pages.map((page) => (
        <NavItem key={page.to} to={page.to} icon={page.icon} label={page.label} />
      ))}
    </nav>
  )
}

export type AppPage = { path: string; search: object }

// The settings sidebar, in the app sidebar's place: your own settings, then the workspace's.
// `back` is the app page settings were opened from, with its search, like /reviews?all=true; `children` is the command
// palette's button.
export default function SettingsNav({ back, className, children }: { back: AppPage; className: string; children: ReactNode }) {
  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-3', className)}>
      {/* The router types `to` as its known paths; back is one of them, read from the location. */}
      <NavItem
        to={back.path as LinkProps['to']}
        search={back.search as LinkProps['search']}
        icon={<ChevronLeftIcon aria-hidden="true" />}
        label="Back to app"
      />
      {children}
      <Group label="You" pages={yourPages} />
      <Group label="Workspace" pages={workspacePages} />
      <Group label="Developer" pages={developerPages} />
    </aside>
  )
}
