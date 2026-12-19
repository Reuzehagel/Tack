import {
  ArchiveBoxArrowDownIcon,
  ArchiveBoxIcon,
  ArchiveBoxXMarkIcon,
  ArrowRightStartOnRectangleIcon,
  ChevronDownIcon,
  Cog6ToothIcon,
  CpuChipIcon,
  DocumentPlusIcon,
  DocumentTextIcon,
  FolderIcon,
  FolderPlusIcon,
  InboxIcon,
  MagnifyingGlassIcon,
  MoonIcon,
  PencilIcon,
  PencilSquareIcon,
  PlusIcon,
  QuestionMarkCircleIcon,
  QueueListIcon,
  SunIcon,
  SwatchIcon,
  TagIcon,
  TrashIcon,
  UserIcon,
  UserCircleIcon,
  UsersIcon,
} from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import Avatar from '@/design-system/components/avatar'
import NavItem from '@/design-system/components/nav-item'
import PullRequestIcon from '@/design-system/components/pull-request-icon'
import Button from '@/design-system/components/button'
import CommandPalette, { type CommandPaletteGroup } from '@/design-system/components/command-palette'
import Kbd from '@/design-system/components/kbd'
import { useShortcutHint } from '@/design-system/shortcuts'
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
import { createDocument } from '@/data/documents'
import { inboxEntries, useInbox } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'
import { isCompleted, useIssues, useProjects } from '@/data/issues'
import { toast } from '@/design-system/components/toast'
import { getMe, signOut } from '@/data/session'
import { archiveProject } from './archive-project'
import NewProjectDialog from './new-project-dialog'
import { type ProjectDialog, ProjectDialogs, ProjectMenuItems } from './project-actions'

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
  search?: (query: string) => CommandPaletteGroup[]
  // The search text as it changes, for results the route fetches.
  onSearchChange?: (query: string) => void
  projectId?: number
  className?: string
}) {
  const navigate = useNavigate()
  const searchHint = useShortcutHint('mod+k')
  const issues = useIssues()
  const open = issues.filter((issue) => !isCompleted(issue))
  const mine = open.filter((issue) => issue.assigneeId === getMe().id)
  const projects = useProjects()
  const [newProject, setNewProject] = useState(false)
  // Archived projects leave the list; ⌘K still goes to them.
  const openProjects = projects.filter((project) => !project.archived)
  const current = projects.find((project) => project.id === projectId)
  const [projectDialog, setProjectDialog] = useState<{ id?: number; dialog: ProjectDialog }>({ dialog: null })
  const notifications = useInbox()
  const questions = useMyQuestions()
  // Unread issues, plus the open questions asked of you, which the Inbox pins until they are answered.
  const unread = (notifications ? inboxEntries(notifications).filter((entry) => entry.unread).length : 0) + (questions?.length ?? 0)

  const run = (action: string) => {
    if (action === 'inbox') navigate({ to: '/inbox' })
    if (action === 'issues') navigate({ to: '/issues' })
    if (action === 'my-issues') navigate({ to: '/my-issues' })
    if (action === 'questions') navigate({ to: '/questions' })
    if (action === 'documents') navigate({ to: '/documents' })
    if (action === 'create-document') {
      createDocument().then(
        (document) => navigate({ to: '/documents/$id', params: { id: String(document.id) } }),
        (error: Error) => toast('Couldn’t create a document', { description: error.message }),
      )
    }
    if (action === 'design-system') navigate({ to: '/settings/design-system' })
    if (action === 'labels') navigate({ to: '/settings/labels' })
    if (action === 'settings') navigate({ to: '/settings' })
    if (action === 'agents') navigate({ to: '/settings/agents' })
    if (action === 'members') navigate({ to: '/settings/members' })
    if (action === 'create-project') setNewProject(true)
    if (current && action === 'edit-project') setProjectDialog({ id: current.id, dialog: 'edit' })
    if (current && action === 'delete-project') setProjectDialog({ id: current.id, dialog: 'delete' })
    if (current && action === 'archive-project') archiveProject(current, !current.archived)
    if (action.startsWith('project:')) navigate({ to: '/projects/$key', params: { key: action.slice('project:'.length) } })
    if (action.startsWith('issue:')) navigate({ to: '/issues/$key', params: { key: action.slice('issue:'.length) } })
    if (action.startsWith('document:')) navigate({ to: '/documents/$id', params: { id: action.slice('document:'.length) } })
    if (action === 'create') onNewIssue()
    if (action === 'light' || action === 'dark') colorScheme.set(action)
    if (action === 'preferences') onOpenPreferences()
    if (action === 'sign-out') signOut()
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
        onAction={run}
        search={search}
        onQueryChange={onSearchChange}
        trigger={
          <Button className="w-full justify-start" aria-keyshortcuts={searchHint.ariaKeyshortcuts}>
            <MagnifyingGlassIcon aria-hidden="true" />
            <span className="flex-1 text-left">Search</span>
            {/* The last key sits 5px from the edge, as from the top, not the button's 10px padding. */}
            {searchHint.text.split('+').map((key, index, keys) => (
              <Kbd key={key} aria-hidden="true" className={index === keys.length - 1 ? '-mr-1.25' : undefined}>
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
              { value: 'issues', label: 'Go to all issues', icon: <QueueListIcon />, keys: ['G', 'I'] },
              { value: 'my-issues', label: 'Go to my issues', icon: <UserCircleIcon />, keys: ['G', 'M'] },
              { value: 'questions', label: 'Go to questions', icon: <QuestionMarkCircleIcon />, keys: ['G', 'Q'] },
              { value: 'documents', label: 'Go to documents', icon: <DocumentTextIcon />, keys: ['G', 'O'] },
              { value: 'settings', label: 'Go to settings', icon: <Cog6ToothIcon />, keys: ['G', 'S'] },
              { value: 'members', label: 'Go to members', icon: <UsersIcon />, keywords: ['people', 'team'] },
              { value: 'labels', label: 'Go to labels', icon: <TagIcon /> },
              { value: 'agents', label: 'Go to agents', icon: <CpuChipIcon />, keywords: ['claude', 'mcp', 'token'] },
              { value: 'design-system', label: 'Go to design system', icon: <SwatchIcon />, keys: ['G', 'D'] },
            ],
          },
          {
            label: 'Projects',
            items: [
              ...projects.map((project) => ({
                value: `project:${project.key}`,
                label: `Go to ${project.name}`,
                ...(project.archived && { prefix: 'Archived', keywords: ['archived'] }),
                icon: project.archived ? <ArchiveBoxIcon /> : <FolderIcon />,
              })),
              { value: 'create-project', label: 'Create project', icon: <FolderPlusIcon /> },
              ...(current
                ? [
                    { value: 'edit-project', label: `Edit ${current.name}'s name and key`, icon: <PencilIcon /> },
                    current.archived
                      ? { value: 'archive-project', label: `Unarchive ${current.name}`, icon: <ArchiveBoxXMarkIcon /> }
                      : { value: 'archive-project', label: `Archive ${current.name}`, icon: <ArchiveBoxArrowDownIcon /> },
                    { value: 'delete-project', label: `Delete ${current.name}`, icon: <TrashIcon /> },
                  ]
                : []),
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
              { value: 'preferences', label: 'Open preferences', icon: <UserIcon />, keywords: ['account', 'profile', 'password', 'theme'] },
              { value: 'sign-out', label: 'Sign out', icon: <ArrowRightStartOnRectangleIcon /> },
            ],
          },
        ]}
      />

      <nav aria-label="Workspace" className="flex flex-col gap-0.5">
        <NavItem to="/inbox" icon={<InboxIcon aria-hidden="true" />} label="Inbox" count={unread || undefined} />
        <NavItem
          to="/issues"
          icon={<QueueListIcon aria-hidden="true" />}
          label="All issues"
          count={open.filter((issue) => openProjects.some((project) => project.id === issue.projectId)).length}
        />
        <NavItem to="/my-issues" icon={<UserCircleIcon aria-hidden="true" />} label="My issues" count={mine.length} />
        <NavItem to="/reviews" icon={<PullRequestIcon />} label="Reviews" />
        <NavItem to="/questions" icon={<QuestionMarkCircleIcon aria-hidden="true" />} label="Questions" />
        <NavItem to="/documents" icon={<DocumentTextIcon aria-hidden="true" />} label="Documents" />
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
              />
            </MenuContextTrigger>
            <MenuContent>
              <ProjectMenuItems project={project} open={(dialog) => setProjectDialog({ id: project.id, dialog })} />
            </MenuContent>
          </Menu>
        ))}
      </nav>
      <NewProjectDialog open={newProject} onOpenChange={setNewProject} />
      <ProjectDialogs
        project={projects.find((project) => project.id === projectDialog.id)}
        dialog={projectDialog.dialog}
        onClose={() => setProjectDialog((state) => ({ ...state, dialog: null }))}
      />
    </aside>
  )
}
