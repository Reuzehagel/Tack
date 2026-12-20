import { ArrowsUpDownIcon, ChevronLeftIcon, CodeBracketIcon, CpuChipIcon, SwatchIcon, TagIcon, UsersIcon } from '@heroicons/react/16/solid'
import type { LinkProps } from '@tanstack/react-router'
import { useId } from 'react'
import { cn } from '@/design-system/cn'
import NavItem from '@/design-system/components/nav-item'

// The workspace's settings sidebar, in the app sidebar's place; your own preferences are a dialog over the app instead.
// `back` is the app page settings were opened from.
export default function SettingsNav({ back, className }: { back: string; className?: string }) {
  const workspace = useId()
  const developer = useId()
  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-3', className)}>
      {/* The router types `to` as its known paths; back is one of them, read from the location. */}
      <NavItem to={back as LinkProps['to']} icon={<ChevronLeftIcon aria-hidden="true" />} label="Back to app" />
      <nav aria-labelledby={workspace} className="flex flex-col gap-0.5">
        <h2 id={workspace} className="pl-2 text-sm text-fg-muted">
          Workspace
        </h2>
        <NavItem to="/settings/members" icon={<UsersIcon aria-hidden="true" />} label="Members" />
        <NavItem to="/settings/labels" icon={<TagIcon aria-hidden="true" />} label="Labels" />
        <NavItem to="/settings/agents" icon={<CpuChipIcon aria-hidden="true" />} label="Agents" />
        <NavItem to="/settings/github" icon={<CodeBracketIcon aria-hidden="true" />} label="GitHub" />
        <NavItem to="/settings/export" icon={<ArrowsUpDownIcon aria-hidden="true" />} label="Export and import" />
      </nav>
      <nav aria-labelledby={developer} className="flex flex-col gap-0.5">
        <h2 id={developer} className="pl-2 text-sm text-fg-muted">
          Developer
        </h2>
        <NavItem to="/settings/design-system" icon={<SwatchIcon aria-hidden="true" />} label="Design system" />
      </nav>
    </aside>
  )
}
