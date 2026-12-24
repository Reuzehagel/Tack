import {
  ArchiveBoxArrowDownIcon,
  ArchiveBoxIcon,
  ArchiveBoxXMarkIcon,
  ArrowRightStartOnRectangleIcon,
  CommandLineIcon,
  DocumentPlusIcon,
  FolderIcon,
  FolderPlusIcon,
  MoonIcon,
  PencilIcon,
  PlusIcon,
  SunIcon,
  TrashIcon,
} from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import CommandPalette, { type CommandPaletteGroup, type CommandPaletteProps } from '@/design-system/components/command-palette'
import { colorScheme } from '@/design-system/color-scheme'
import { useProjects } from '@/data/issues'
import { signOut } from '@/data/session'
import { archiveProject } from './archive-project'
import { destinations } from './destinations'
import { type ProjectAction, ProjectDialogs } from './project-actions'
import ProjectDialog from './project-dialog'
import { useNewDocument } from './use-new-document'

// ⌘K, with every action in Tack. `issue` is what it does to the issue at hand, listed first, and `search` lists results
// under the actions; the route builds both, as the shell holds no issue parts.
// `projectId` is the project of the page shown, which it offers to edit, archive or delete.
export default function AppPalette({
  open,
  onOpenChange,
  finalFocus,
  issue,
  onNewIssue,
  onShowShortcuts,
  search,
  onSearchChange,
  projectId,
}: Pick<CommandPaletteProps, 'open' | 'onOpenChange' | 'finalFocus'> & {
  issue: Pick<CommandPaletteProps, 'context' | 'groups' | 'pages'>
  onNewIssue: () => void
  onShowShortcuts: () => void
  search: (query: string) => CommandPaletteGroup[]
  // The search text as it changes, for results the route fetches.
  onSearchChange: (query: string) => void
  projectId: number | undefined
}) {
  const navigate = useNavigate()
  const newDocument = useNewDocument()
  const projects = useProjects()
  const project = projects.find((one) => one.id === projectId)
  const [newProject, setNewProject] = useState(false)
  // The project a dialog is about stays its own while the page behind it changes.
  const [dialog, setDialog] = useState<{ id?: number; action: ProjectAction }>({ action: null })

  return (
    <>
      <CommandPalette
        search={search}
        onQueryChange={onSearchChange}
        open={open}
        onOpenChange={onOpenChange}
        finalFocus={finalFocus}
        context={issue.context}
        pages={issue.pages}
        groups={[
          ...issue.groups,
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
              ...projects.map((one) => ({
                value: one.key,
                label: `Go to ${one.name}`,
                ...(one.archived && { prefix: 'Archived', keywords: ['archived'] }),
                icon: one.archived ? <ArchiveBoxIcon /> : <FolderIcon />,
                onSelect: () => navigate({ to: '/projects/$key', params: { key: one.key } }),
              })),
              {
                value: 'create-project',
                label: 'New project',
                keywords: ['create project'],
                icon: <FolderPlusIcon />,
                onSelect: () => setNewProject(true),
              },
              ...(project
                ? [
                    {
                      value: 'edit-project',
                      label: `Edit ${project.name}'s name and key`,
                      icon: <PencilIcon />,
                      onSelect: () => setDialog({ id: project.id, action: 'edit' }),
                    },
                    {
                      value: 'archive-project',
                      label: `${project.archived ? 'Unarchive' : 'Archive'} ${project.name}`,
                      icon: project.archived ? <ArchiveBoxXMarkIcon /> : <ArchiveBoxArrowDownIcon />,
                      onSelect: () => archiveProject(project, !project.archived),
                    },
                    {
                      value: 'delete-project',
                      label: `Delete ${project.name}`,
                      icon: <TrashIcon />,
                      onSelect: () => setDialog({ id: project.id, action: 'delete' }),
                    },
                  ]
                : []),
            ],
          },
          {
            label: 'Issues',
            items: [{ value: 'create', label: 'New issue', keywords: ['create issue'], icon: <PlusIcon />, keys: ['C'], onSelect: onNewIssue }],
          },
          {
            label: 'Documents',
            items: [
              { value: 'create-document', label: 'New document', keywords: ['create document'], icon: <DocumentPlusIcon />, onSelect: newDocument },
            ],
          },
          {
            label: 'Theme',
            items: [
              { value: 'light', label: 'Switch to light theme', icon: <SunIcon />, onSelect: () => colorScheme.set('light') },
              { value: 'dark', label: 'Switch to dark theme', icon: <MoonIcon />, onSelect: () => colorScheme.set('dark') },
            ],
          },
          {
            label: 'Help',
            items: [
              {
                value: 'shortcuts',
                label: 'Show keyboard shortcuts',
                keywords: ['hotkeys', 'help'],
                icon: <CommandLineIcon />,
                keys: ['?'],
                onSelect: onShowShortcuts,
              },
            ],
          },
          {
            label: 'Account',
            items: [{ value: 'sign-out', label: 'Sign out', icon: <ArrowRightStartOnRectangleIcon />, onSelect: signOut }],
          },
        ]}
      />
      <ProjectDialog open={newProject} onOpenChange={setNewProject} />
      <ProjectDialogs
        project={projects.find((one) => one.id === dialog.id)}
        dialog={dialog.action}
        onClose={() => setDialog((state) => ({ ...state, action: null }))}
      />
    </>
  )
}
