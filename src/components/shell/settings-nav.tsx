import { ChevronLeftIcon } from '@heroicons/react/16/solid'
import type { LinkProps } from '@tanstack/react-router'
import { useId } from 'react'
import { cn } from '@/design-system/cn'
import NavItem from '@/design-system/components/nav-item'
import { type Destination, developerPages, workspacePages } from './destinations'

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

// The workspace's settings sidebar, in the app sidebar's place; your own preferences are a dialog over the app instead.
// `back` is the app page settings were opened from.
export default function SettingsNav({ back, className }: { back: string; className: string }) {
  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-3', className)}>
      {/* The router types `to` as its known paths; back is one of them, read from the location. */}
      <NavItem to={back as LinkProps['to']} icon={<ChevronLeftIcon aria-hidden="true" />} label="Back to app" />
      <Group label="Workspace" pages={workspacePages} />
      <Group label="Developer" pages={developerPages} />
    </aside>
  )
}
