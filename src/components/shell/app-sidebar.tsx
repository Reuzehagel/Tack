import {
  ArchiveBoxArrowDownIcon,
  ArchiveBoxIcon,
  ArchiveBoxXMarkIcon,
  ArrowRightStartOnRectangleIcon,
  ChevronDownIcon,
  Cog6ToothIcon,
  DocumentPlusIcon,
  FolderIcon,
  FolderPlusIcon,
  MoonIcon,
  PencilIcon,
  PencilSquareIcon,
  PlusIcon,
  SunIcon,
  TrashIcon,
  UserIcon,
} from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import Avatar from '@/design-system/components/avatar'
import NavItem from '@/design-system/components/nav-item'
import Button from '@/design-system/components/button'
import CommandPalette, { type CommandPaletteGroup } from '@/design-system/components/command-palette'
import {
  Menu,
  MenuContent,
  MenuContextTrigger,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@/design-system/components/menu'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { cn } from '@/design-system/cn'
import { colorScheme } from '@/design-system/color-scheme'
import { inboxEntries, useInbox } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'
import { isCompleted, useIssues, useProjects } from '@/data/issues'
import { getMe, signOut } from '@/data/session'
import { archiveProject } from './archive-project'
import { type Destination, appPages, destinations } from './destinations'
import { type ProjectAction, ProjectDialogs, ProjectMenuItems } from './project-actions'
import ProjectDialog from './project-dialog'
import ProjectMeter from './project-meter'
import { useNewDocument } from './use-new-document'

// You, by picture and name: opens the menu for your own preferences, the workspace's settings and signing out.
function WorkspaceMenu({ onOpenPreferences }: { onOpenPreferences: () => void }) {
  const navigate = useNavigate()
  // Saving the account reloads the issues, which renders the sidebar and this again with the new name and picture.
  const me = getMe()
  return (
    <Menu>
      {/* A nav row's padding and gap, and the avatar in a 16px icon's room, so it lines up with the nav below. */}
      <MenuTrigger render={<Button variant="ghost" size="row" className="min-w-0 flex-1 justify-start" />}>
        <Avatar name={me.name} src={me.avatarUrl} size="sm" className="-mx-0.5" />
        <span className="truncate font-medium text-fg">{me.name}</span>
        <ChevronDownIcon aria-hidden="true" />
      </MenuTrigger>
      <MenuContent align="start" className="w-56">
        <MenuGroup>
          <MenuGroupLabel>
            <span className="block truncate">{me.email}</span>
          </MenuGroupLabel>
          <MenuItem onSelect={onOpenPreferences}>
            <UserIcon aria-hidden="true" />
            Preferences
          </MenuItem>
          <MenuItem onSelect={() => navigate({ to: '/settings' })}>
            <Cog6ToothIcon aria-hidden="true" />
            Settings
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem onSelect={signOut}>
          <ArrowRightStartOnRectangleIcon aria-hidden="true" />
          Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

// className places it: the shell hides it below md and shows it in a dialog instead.
// `search` lists results under the palette's actions; the route builds them, as the sidebar holds no issue parts.
// `projectId` is the project of the page shown, which the palette offers to edit, archive or delete.
// The shell owns the preferences dialog, as it does the new-issue one.
export default function AppSidebar({
  onNewIssue,
  onOpenPreferences,
  search,
  onSearchChange,
  projectId,
  className,
}: {
  onNewIssue: () => void
  onOpenPreferences: () => void
  search: (query: string) => CommandPaletteGroup[]
  // The search text as it changes, for results the route fetches.
  onSearchChange: (query: string) => void
  projectId: number | undefined
  className: string
}) {
  const navigate = useNavigate()
  const newDocument = useNewDocument()
  const issues = useIssues()
  const open = issues.filter((issue) => !isCompleted(issue))
  const mine = open.filter((issue) => issue.assigneeId === getMe().id)
  const projects = useProjects()
  const [newProject, setNewProject] = useState(false)
  // Archived projects leave the list; ⌘K still goes to them.
  const openProjects = projects.filter((project) => !project.archived)
  const current = projects.find((project) => project.id === projectId)
  const [projectDialog, setProjectDialog] = useState<{ id?: number; dialog: ProjectAction }>({ dialog: null })
  const notifications = useInbox()
  const questions = useMyQuestions()
  // Unread issues, plus the open questions asked of you, which the Inbox pins until they are answered.
  const unread = (notifications ? inboxEntries(notifications).filter((entry) => entry.unread).length : 0) + (questions?.length ?? 0)
  const counts: Partial<Record<Destination['to'], number>> = {
    '/inbox': unread || undefined,
    '/issues': open.filter((issue) => openProjects.some((project) => project.id === issue.projectId)).length,
    '/my-issues': mine.length,
  }

  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-3', className)}>
      <div className="flex items-center gap-2">
        <WorkspaceMenu onOpenPreferences={onOpenPreferences} />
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
        search={search}
        onQueryChange={onSearchChange}
        className="w-full"
        groups={[
          {
            label: 'Navigation',
            items: destinations.map(({ to, label, name = label.toLowerCase(), icon, key, keywords }) => ({
              value: to,
              label: `Go to ${name}`,
              icon,
              keywords,
              keys: key ? ['G', key.toUpperCase()] : undefined,
              onSelect: () => navigate({ to }),
            })),
          },
          {
            label: 'Projects',
            items: [
              ...projects.map((project) => ({
                value: project.key,
                label: `Go to ${project.name}`,
                ...(project.archived && { prefix: 'Archived', keywords: ['archived'] }),
                icon: project.archived ? <ArchiveBoxIcon /> : <FolderIcon />,
                onSelect: () => navigate({ to: '/projects/$key', params: { key: project.key } }),
              })),
              { value: 'create-project', label: 'Create project', icon: <FolderPlusIcon />, onSelect: () => setNewProject(true) },
              ...(current
                ? [
                    {
                      value: 'edit-project',
                      label: `Edit ${current.name}'s name and key`,
                      icon: <PencilIcon />,
                      onSelect: () => setProjectDialog({ id: current.id, dialog: 'edit' }),
                    },
                    {
                      value: 'archive-project',
                      label: `${current.archived ? 'Unarchive' : 'Archive'} ${current.name}`,
                      icon: current.archived ? <ArchiveBoxXMarkIcon /> : <ArchiveBoxArrowDownIcon />,
                      onSelect: () => archiveProject(current, !current.archived),
                    },
                    {
                      value: 'delete-project',
                      label: `Delete ${current.name}`,
                      icon: <TrashIcon />,
                      onSelect: () => setProjectDialog({ id: current.id, dialog: 'delete' }),
                    },
                  ]
                : []),
            ],
          },
          {
            label: 'Issues',
            items: [{ value: 'create', label: 'Create issue', icon: <PlusIcon />, keys: ['C'], onSelect: onNewIssue }],
          },
          {
            label: 'Documents',
            items: [{ value: 'create-document', label: 'Create document', icon: <DocumentPlusIcon />, onSelect: newDocument }],
          },
          {
            label: 'Preferences',
            items: [
              { value: 'light', label: 'Switch to light theme', icon: <SunIcon />, onSelect: () => colorScheme.set('light') },
              { value: 'dark', label: 'Switch to dark theme', icon: <MoonIcon />, onSelect: () => colorScheme.set('dark') },
            ],
          },
          {
            label: 'Account',
            items: [
              {
                value: 'preferences',
                label: 'Open preferences',
                icon: <UserIcon />,
                keywords: ['account', 'profile', 'password', 'theme'],
                onSelect: onOpenPreferences,
              },
              { value: 'sign-out', label: 'Sign out', icon: <ArrowRightStartOnRectangleIcon />, onSelect: signOut },
            ],
          },
        ]}
      />

      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        {appPages.map((page) => (
          <NavItem key={page.to} to={page.to} icon={page.icon} label={page.label} count={counts[page.to]} />
        ))}
      </nav>

      <nav aria-labelledby="projects-heading" className="flex flex-col gap-0.5">
        <div className="flex items-center justify-between pl-2">
          <h2 id="projects-heading" className="text-sm text-fg-muted">
            Projects
          </h2>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label="New project" onClick={() => setNewProject(true)} />}>
              <PlusIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>New project</TooltipContent>
          </Tooltip>
        </div>
        {openProjects.map((project) => (
          <Menu key={project.id}>
            <MenuContextTrigger className="flex flex-col">
              <NavItem
                to="/projects/$key"
                params={{ key: project.key }}
                icon={<FolderIcon aria-hidden="true" />}
                label={project.name}
                detail={project.key}
                count={open.filter((issue) => issue.projectId === project.id).length}
              >
                <ProjectMeter project={project} issues={issues} />
              </NavItem>
            </MenuContextTrigger>
            <MenuContent>
              <ProjectMenuItems project={project} open={(dialog) => setProjectDialog({ id: project.id, dialog })} />
            </MenuContent>
          </Menu>
        ))}
      </nav>
      <ProjectDialog open={newProject} onOpenChange={setNewProject} />
      <ProjectDialogs
        project={projects.find((project) => project.id === projectDialog.id)}
        dialog={projectDialog.dialog}
        onClose={() => setProjectDialog((state) => ({ ...state, dialog: null }))}
      />
    </aside>
  )
}
