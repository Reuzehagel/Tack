import { ArchiveBoxArrowDownIcon, ArchiveBoxXMarkIcon, PencilIcon, TrashIcon } from '@heroicons/react/16/solid'
import { useMatch, useNavigate } from '@tanstack/react-router'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import { MenuItem, MenuSeparator } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { type Project, deleteProject, useIssues, useIssuesHere } from '@/data/issues'
import { archiveProject } from './archive-project'
import ProjectDialog from './project-dialog'

// What a project's menu, its sidebar row's right-click menu and ⌘K can open.
export type ProjectAction = 'edit' | 'delete' | null

// The items for a project's menu; edit and delete open ProjectDialogs through `open`.
export function ProjectMenuItems({ project, open }: { project: Project; open: (dialog: ProjectAction) => void }) {
  return (
    <>
      <MenuItem onSelect={() => open('edit')}>
        <PencilIcon aria-hidden="true" />
        Edit name and key…
      </MenuItem>
      <MenuItem onSelect={() => archiveProject(project, !project.archived)}>
        {project.archived ? <ArchiveBoxXMarkIcon aria-hidden="true" /> : <ArchiveBoxArrowDownIcon aria-hidden="true" />}
        {project.archived ? 'Unarchive' : 'Archive'}
      </MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={() => open('delete')}>
        <TrashIcon aria-hidden="true" />
        Delete…
      </MenuItem>
    </>
  )
}

// Rendered beside the menu that opens them, so they outlive it.
export function ProjectDialogs({ project, dialog, onClose }: { project: Project | undefined; dialog: ProjectAction; onClose: () => void }) {
  if (!project) return null
  return (
    <>
      {/* Keyed so each open starts from the project as it is now. */}
      <ProjectDialog key={`${project.id}-${dialog}`} project={project} open={dialog === 'edit'} onOpenChange={(open) => !open && onClose()} />
      <DeleteProjectDialog project={project} open={dialog === 'delete'} onClose={onClose} />
    </>
  )
}

// A project with issues can't be deleted, so the dialog offers to archive it instead.
function DeleteProjectDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const shown = useMatch({ from: '/_app/projects/$key', shouldThrow: false })?.params.key
  const here = useIssuesHere()
  const count = useIssues().filter((issue) => issue.projectId === project.id).length

  const remove = () =>
    deleteProject(project.id).then(
      () => {
        if (shown === project.key) navigate({ to: '/issues' })
        toast(`${project.name} deleted`)
      },
      (error: Error) => toast('Couldn’t delete the project', { description: error.message }),
    )

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm" container={document.body} className="flex flex-col gap-4">
        {count > 0 ? (
          <>
            <DialogTitle>{project.archived ? `${project.name} can’t be deleted` : `Archive ${project.name} instead?`}</DialogTitle>
            <DialogDescription>
              {project.name} has {count === 1 ? '1 issue' : `${count} issues`}, and only an empty project can be deleted.{' '}
              {project.archived
                ? 'Move its issues to another project first.'
                : 'Archiving takes it out of the sidebar and All issues; its issues stay at their links and in search.'}
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button />}>Cancel</DialogClose>
              {!project.archived && (
                <DialogClose render={<Button variant="primary" />} onClick={() => archiveProject(project, true)}>
                  Archive project
                </DialogClose>
              )}
            </div>
          </>
        ) : (
          <>
            <DialogTitle>Delete {project.name}?</DialogTitle>
            <DialogDescription>
              {here ? 'It has no issues.' : 'Only an empty project can be deleted.'} It’s deleted for everyone and can’t be restored.
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button />}>Cancel</DialogClose>
              <DialogClose render={<Button variant="danger" />} onClick={remove}>
                Delete project
              </DialogClose>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
