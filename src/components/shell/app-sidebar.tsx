import {
  ArrowRightStartOnRectangleIcon,
  DocumentPlusIcon,
  DocumentTextIcon,
  InboxIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PencilSquareIcon,
  PlusIcon,
  QueueListIcon,
  SunIcon,
  SwatchIcon,
  UserIcon,
  UserCircleIcon,
} from '@heroicons/react/16/solid'
import { Link, type LinkProps, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import Button from '@/design-system/components/button'
import CommandPalette from '@/design-system/components/command-palette'
import Kbd from '@/design-system/components/kbd'
import { useShortcutHint } from '@/design-system/shortcuts'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { cn } from '@/design-system/cn'
import { colorScheme } from '@/design-system/color-scheme'
import { createDocument } from '@/data/documents'
import { inboxEntries, useInbox } from '@/data/inbox'
import { useIssues } from '@/data/issues'
import { toast } from '@/design-system/components/toast'
import { getMe, signOut } from '@/data/session'

function NavItem({ to, icon, label, count }: { to: LinkProps['to']; icon: ReactNode; label: string; count?: number }) {
  return (
    <Link
      to={to}
      className="relative flex h-7 items-center gap-2 rounded-md px-2 text-base before:absolute before:inset-x-0 before:-inset-y-px text-fg-muted transition-colors duration-100 ease-out hover:bg-hover hover:text-fg data-[status=active]:bg-selected data-[status=active]:text-fg [&_svg]:size-4"
    >
      {icon}
      {label}
      {count !== undefined && <span className="ml-auto text-sm text-fg-muted tabular-nums">{count}</span>}
    </Link>
  )
}

// className places it: the shell hides it below md and shows it in a dialog instead.
export default function AppSidebar({ onNewIssue, className }: { onNewIssue: () => void; className?: string }) {
  const navigate = useNavigate()
  const searchHint = useShortcutHint('mod+k')
  const issues = useIssues()
  const open = issues.filter((issue) => issue.status !== 'done' && issue.status !== 'canceled')
  const mine = open.filter((issue) => issue.assigneeId === getMe().id)
  const notifications = useInbox()
  const unread = notifications && inboxEntries(notifications).filter((entry) => entry.unread).length

  const run = (action: string) => {
    if (action === 'inbox') navigate({ to: '/inbox' })
    if (action === 'issues') navigate({ to: '/issues' })
    if (action === 'my-issues') navigate({ to: '/my-issues' })
    if (action === 'documents') navigate({ to: '/documents' })
    if (action === 'create-document') {
      createDocument().then(
        (document) => navigate({ to: '/documents/$id', params: { id: String(document.id) } }),
        (error: Error) => toast("Couldn't create a document", { description: error.message }),
      )
    }
    if (action === 'design-system') navigate({ to: '/design-system' })
    if (action === 'create') onNewIssue()
    if (action === 'light' || action === 'dark') colorScheme.set(action)
    if (action === 'account') navigate({ to: '/account' })
    if (action === 'sign-out') signOut()
  }

  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 px-3 py-3', className)}>
      <div className="flex items-center gap-2 px-1">
        <span className="flex size-6 items-center justify-center rounded-md bg-accent text-sm font-semibold text-fg-on-accent">
          T
        </span>
        <span className="flex-1 font-semibold">Tack</span>
        <Tooltip shortcut="c">
          <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label="New issue" onClick={onNewIssue} />}>
            <PencilSquareIcon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>
            New issue
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
      </div>

      <CommandPalette
        onAction={run}
        trigger={
          <Button className="w-full justify-start" aria-keyshortcuts={searchHint.ariaKeyshortcuts}>
            <MagnifyingGlassIcon aria-hidden="true" />
            <span className="flex-1 text-left">Search</span>
            {searchHint.text.split('+').map((key) => (
              <Kbd key={key} aria-hidden="true">
                {key}
              </Kbd>
            ))}
          </Button>
        }
        groups={[
          {
            label: 'Navigation',
            items: [
              { value: 'inbox', label: 'Go to inbox', icon: <InboxIcon />, keys: ['G', 'N'] },
              { value: 'issues', label: 'Go to issues', icon: <QueueListIcon />, keys: ['G', 'I'] },
              { value: 'my-issues', label: 'Go to my issues', icon: <UserCircleIcon />, keys: ['G', 'M'] },
              { value: 'documents', label: 'Go to documents', icon: <DocumentTextIcon />, keys: ['G', 'O'] },
              { value: 'design-system', label: 'Go to design system', icon: <SwatchIcon />, keys: ['G', 'D'] },
            ],
          },
          {
            label: 'Issues',
            items: [{ value: 'create', label: 'Create issue', icon: <PlusIcon />, keys: ['C'] }],
          },
          {
            label: 'Documents',
            items: [{ value: 'create-document', label: 'Create document', icon: <DocumentPlusIcon /> }],
          },
          {
            label: 'Preferences',
            items: [
              { value: 'light', label: 'Switch to light theme', icon: <SunIcon /> },
              { value: 'dark', label: 'Switch to dark theme', icon: <MoonIcon /> },
            ],
          },
          {
            label: 'Account',
            items: [
              { value: 'account', label: 'Go to account', icon: <UserIcon /> },
              { value: 'sign-out', label: 'Sign out', icon: <ArrowRightStartOnRectangleIcon /> },
            ],
          },
        ]}
      />

      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        <NavItem to="/inbox" icon={<InboxIcon aria-hidden="true" />} label="Inbox" count={unread || undefined} />
        <NavItem to="/issues" icon={<QueueListIcon aria-hidden="true" />} label="Issues" count={open.length} />
        <NavItem to="/my-issues" icon={<UserCircleIcon aria-hidden="true" />} label="My issues" count={mine.length} />
        <NavItem to="/documents" icon={<DocumentTextIcon aria-hidden="true" />} label="Documents" />
      </nav>

      <nav aria-label="Tools" className="mt-auto flex flex-col gap-0.5">
        <NavItem to="/design-system" icon={<SwatchIcon aria-hidden="true" />} label="Design system" />
        <NavItem to="/account" icon={<UserIcon aria-hidden="true" />} label="Account" />
        <Button variant="ghost" onClick={signOut} className="w-full justify-start">
          <ArrowRightStartOnRectangleIcon aria-hidden="true" />
          <span>Sign out</span>
        </Button>
      </nav>
    </aside>
  )
}
