import {
  AdjustmentsHorizontalIcon,
  ArrowsUpDownIcon,
  CodeBracketIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  DocumentTextIcon,
  InboxIcon,
  LockClosedIcon,
  QueueListIcon,
  SwatchIcon,
  TagIcon,
  UserCircleIcon,
  UserIcon,
  UsersIcon,
} from '@heroicons/react/16/solid'
import type { LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import PullRequestIcon from '@/design-system/components/pull-request-icon'

// The pages a nav lists, each once: the sidebar, SettingsNav, the palette's "Go to …" and the G shortcuts all read them.
// `key` is pressed after G. `name` is the label inside a sentence, where it isn't just the label in lowercase.
export type Destination = { to: NonNullable<LinkProps['to']>; label: string; name?: string; icon: ReactNode; key?: string; keywords?: string[] }

export const appPages: Destination[] = [
  { to: '/inbox', label: 'Inbox', icon: <InboxIcon aria-hidden="true" />, key: 'n' },
  { to: '/issues', label: 'All issues', icon: <QueueListIcon aria-hidden="true" />, key: 'i' },
  { to: '/my-issues', label: 'My issues', icon: <UserCircleIcon aria-hidden="true" />, key: 'm' },
  { to: '/reviews', label: 'Reviews', icon: <PullRequestIcon />, key: 'r' },
  { to: '/documents', label: 'Documents', icon: <DocumentTextIcon aria-hidden="true" />, key: 'o' },
]

export const yourPages: Destination[] = [
  {
    to: '/settings/profile',
    label: 'Profile',
    icon: <UserIcon aria-hidden="true" />,
    keywords: ['account', 'name', 'picture', 'connect github'],
  },
  { to: '/settings/security', label: 'Security', icon: <LockClosedIcon aria-hidden="true" />, keywords: ['password', 'sign out devices'] },
  {
    to: '/settings/preferences',
    label: 'Preferences',
    icon: <AdjustmentsHorizontalIcon aria-hidden="true" />,
    keywords: ['theme', 'appearance', 'progress', 'email', 'notifications'],
  },
]

export const workspacePages: Destination[] = [
  { to: '/settings/members', label: 'Members', icon: <UsersIcon aria-hidden="true" />, keywords: ['people', 'team'] },
  { to: '/settings/labels', label: 'Labels', icon: <TagIcon aria-hidden="true" /> },
  { to: '/settings/agents', label: 'Agents', icon: <CpuChipIcon aria-hidden="true" />, keywords: ['claude', 'mcp', 'token'] },
  { to: '/settings/github', label: 'GitHub', name: 'GitHub', icon: <CodeBracketIcon aria-hidden="true" /> },
  { to: '/settings/export', label: 'Export and import', icon: <ArrowsUpDownIcon aria-hidden="true" /> },
]

export const developerPages: Destination[] = [
  { to: '/settings/design-system', label: 'Design system', icon: <SwatchIcon aria-hidden="true" />, key: 'd' },
]

export const destinations: Destination[] = [
  ...appPages,
  // No nav row: the sidebar's top menu opens it.
  { to: '/settings', label: 'Settings', icon: <Cog6ToothIcon aria-hidden="true" />, key: 's' },
  ...yourPages,
  ...workspacePages,
  ...developerPages,
]
