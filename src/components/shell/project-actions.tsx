import { ArchiveBoxArrowDownIcon, ArchiveBoxXMarkIcon, PencilIcon, TrashIcon } from '@heroicons/react/16/solid'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { useState } from 'react'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { MenuItem, MenuSeparator } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { type Project, deleteProject, updateProject, useIssues } from '@/data/issues'
import { archiveProject } from './archive-project'

// What a project's menu, its sidebar row's right-click menu and ⌘K can open.
export type ProjectDialog = 'edit' | 'delete' | null

// The items for a project's menu; edit and delete open ProjectDialogs through `open`.
export function ProjectMenuItems({ project, open }: { project: Project; open: (dialog: ProjectDialog) => void }) {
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
export function ProjectDialogs({ project, dialog, onClose }: { project: Project | undefined; dialog: ProjectDialog; onClose: () => void }) {
  if (!project) return null
  return (
    <>
      {/* Keyed so each open starts from the project as it is now. */}
      <EditProjectDialog key={`${project.id}-${dialog}`} project={project} open={dialog === 'edit'} onClose={onClose} />
      <DeleteProjectDialog project={project} open={dialog === 'delete'} onClose={onClose} />
    </>
  )
}

function EditProjectDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const [name, setName] = useState(project.name)
  const [key, setKey] = useState(project.key)
  const [saving, setSaving] = useState(false)
  const patch = { ...(name.trim() !== project.name && { name: name.trim() }), ...(key !== project.key && { key }) }
  const ready = name.trim() !== '' && /^[A-Z][A-Z0-9]{1,4}$/.test(key) && Object.keys(patch).length > 0 && !saving

  const save = async () => {
    if (!ready) return
    setSaving(true)
    try {
      await updateProject(project.id, patch)
      onClose()
    } catch (error) {
      // The dialog stays open with what was typed, so a taken key can be changed.
      toast("Couldn't save the project", { description: (error as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm" container={document.body}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <DialogTitle>Edit project</DialogTitle>
          <DialogDescription>
            {key !== project.key && /^[A-Z][A-Z0-9]{1,4}$/.test(key)
              ? `${project.key}-1 becomes ${key}-1, and so on. Links to ${project.key} keys keep working.`
              : "Its key starts each of its issues' IDs, like WEB-1."}
          </DialogDescription>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-fg-muted">
              Name
              <Input autoFocus value={name} onValueChange={setName} className="w-full" />
            </label>
            <label className="flex w-24 shrink-0 flex-col gap-1 text-sm text-fg-muted">
              Key
              <Input maxLength={5} value={key} onValueChange={(value) => setKey(value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} className="w-full" />
            </label>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" disabled={!ready}>
              Save
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// A project with issues can't be deleted, so the dialog offers to archive it instead.
function DeleteProjectDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const navigate = useNavigate()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const count = useIssues().filter((issue) => issue.projectId === project.id).length

  const remove = () =>
    deleteProject(project.id).then(
      () => {
        if (path === `/projects/${project.key.toLowerCase()}`) navigate({ to: '/issues' })
        toast(`${project.name} deleted`)
      },
      (error: Error) => toast("Couldn't delete the project", { description: error.message }),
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
                  Archive
                </DialogClose>
              )}
            </div>
          </>
        ) : (
          <>
            <DialogTitle>Delete {project.name}?</DialogTitle>
            <DialogDescription>It has no issues, so nothing else is lost.</DialogDescription>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button />}>Cancel</DialogClose>
              <DialogClose render={<Button variant="danger" />} onClick={remove}>
                Delete
              </DialogClose>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
