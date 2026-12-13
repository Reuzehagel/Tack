import { CpuChipIcon, SwatchIcon, TagIcon, UserIcon } from '@heroicons/react/16/solid'
import { Outlet, createFileRoute } from '@tanstack/react-router'
import { NavItem } from '@/components/shell/app-sidebar'

export const Route = createFileRoute('/_app/settings')({ component: Settings })

// Settings' own nav beside its page; on a phone it runs along the top. Each page keeps its own header.
function Settings() {
  return (
    <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
      <nav aria-labelledby="settings-heading" className="flex shrink-0 flex-col border-b border-edge sm:w-48 sm:border-r sm:border-b-0">
        <h2 id="settings-heading" className="flex h-12 shrink-0 items-center px-4 font-medium max-sm:sr-only">
          Settings
        </h2>
        <div className="flex gap-0.5 overflow-x-auto p-2 sm:flex-col">
          <NavItem to="/settings/account" icon={<UserIcon aria-hidden="true" />} label="Account" className="shrink-0" />
          <NavItem to="/settings/labels" icon={<TagIcon aria-hidden="true" />} label="Labels" className="shrink-0" />
          <NavItem to="/settings/agents" icon={<CpuChipIcon aria-hidden="true" />} label="Agents" className="shrink-0" />
          <NavItem to="/design-system" icon={<SwatchIcon aria-hidden="true" />} label="Design system" className="shrink-0" />
        </div>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Outlet />
      </div>
    </div>
  )
}
