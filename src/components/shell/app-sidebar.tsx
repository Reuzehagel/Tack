import {
  ArrowRightStartOnRectangleIcon,
  ChevronDownIcon,
  Cog6ToothIcon,
  CommandLineIcon,
  FolderIcon,
  PencilSquareIcon,
  PlusIcon,
} from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import Avatar from '@/design-system/components/avatar'
import NavItem from '@/design-system/components/nav-item'
import Button from '@/design-system/components/button'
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
import { inboxEntries, useInbox, withoutAsked } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'
import { isCompleted, useIssues, useIssuesHere, useProjects } from '@/data/issues'
import { getMe, signOut } from '@/data/session'
import { type Destination, appPages } from './destinations'
import { type ProjectAction, ProjectDialogs, ProjectMenuItems } from './project-actions'
import ProjectDialog from './project-dialog'
import ProjectMeter from './project-meter'

// You, by picture and name: opens the menu for the settings, the shortcuts and signing out.
function WorkspaceMenu({ onShowShortcuts }: { onShowShortcuts: () => void }) {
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
          <MenuItem onSelect={() => navigate({ to: '/settings' })}>
            <Cog6ToothIcon aria-hidden="true" />
            Settings
          </MenuItem>
          <MenuItem shortcut="?" onSelect={onShowShortcuts}>
            <CommandLineIcon aria-hidden="true" />
            Keyboard shortcuts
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
// `children` is the command palette's button, which the settings sidebar holds too.
export default function AppSidebar({
  onNewIssue,
  onShowShortcuts,
  className,
  children,
}: {
  onNewIssue: () => void
  onShowShortcuts: () => void
  className: string
  children: ReactNode
}) {
  const issues = useIssues()
  const here = useIssuesHere()
  const open = issues.filter((issue) => !isCompleted(issue))
  const mine = open.filter((issue) => issue.assigneeId === getMe().id)
  const projects = useProjects()
  const [newProject, setNewProject] = useState(false)
  // Archived projects leave the list; ⌘K still goes to them. They come with the issues, whose count and progress their
  // rows hold: a row without them would grow under the pointer.
  const openProjects = here ? projects.filter((project) => !project.archived) : []
  const [projectDialog, setProjectDialog] = useState<{ id?: number; dialog: ProjectAction }>({ dialog: null })
  const notifications = useInbox()
  const questions = useMyQuestions()
  // The open questions asked of you, which the Inbox pins until they are answered, plus the other issues unread.
  const unread = (questions?.length ?? 0) + withoutAsked(inboxEntries(notifications ?? []), questions).filter((entry) => entry.unread).length
  const counts: Partial<Record<Destination['to'], number>> = {
    '/inbox': unread || undefined,
    ...(here && {
      '/issues': open.filter((issue) => openProjects.some((project) => project.id === issue.projectId)).length,
      '/my-issues': mine.length,
    }),
  }

  return (
    <aside className={cn('flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-3 py-3', className)}>
      <div className="flex items-center gap-2">
        <WorkspaceMenu onShowShortcuts={onShowShortcuts} />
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

      {children}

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
