import { ArchiveBoxArrowDownIcon, ArchiveBoxXMarkIcon, CodeBracketIcon, PencilIcon, TrashIcon } from '@heroicons/react/16/solid'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { type GitHubStatus, getGitHub, setProjectRepos } from '@/data/github'
import Checkbox from '@/design-system/components/checkbox'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { MenuItem, MenuSeparator } from '@/design-system/components/menu'
import { holds } from '@/design-system/search-text'
import { toast } from '@/design-system/components/toast'
import { type Project, deleteProject, updateProject, useIssues, useProjects } from '@/data/issues'
import { archiveProject } from './archive-project'

// What a project's menu, its sidebar row's right-click menu and ⌘K can open.
export type ProjectDialog = 'edit' | 'repos' | 'delete' | null

// The items for a project's menu; edit and delete open ProjectDialogs through `open`.
export function ProjectMenuItems({ project, open }: { project: Project; open: (dialog: ProjectDialog) => void }) {
  return (
    <>
      <MenuItem onSelect={() => open('edit')}>
        <PencilIcon aria-hidden="true" />
        Edit name and key…
      </MenuItem>
      <MenuItem onSelect={() => open('repos')}>
        <CodeBracketIcon aria-hidden="true" />
        GitHub repositories…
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
      <ReposDialog key={`${project.id}-repos-${dialog}`} project={project} open={dialog === 'repos'} onClose={onClose} />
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

// The repositories whose pull requests belong to this project. Checking one linked to another project moves it here.
function ReposDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const [status, setStatus] = useState<GitHubStatus>()
  const [chosen, setChosen] = useState<Set<number>>(new Set())
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const projects = useProjects()
  const shown = status?.repos.filter((repo) => !query.trim() || holds(repo.fullName, query)) ?? []
  // Loaded, and GitHub shows no repository to link.
  const nothing = status !== undefined && status.repos.length === 0
  useEffect(() => {
    if (!open) return
    getGitHub().then(
      (next) => {
        setStatus(next)
        setChosen(new Set(next.repos.filter((repo) => repo.projectId === project.id).map((repo) => repo.id)))
      },
      (error: Error) => toast("Couldn't load the repositories", { description: error.message }),
    )
  }, [open, project.id])

  const toggle = (id: number, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })

  const save = async () => {
    setSaving(true)
    try {
      await setProjectRepos(project.id, [...chosen])
      onClose()
    } catch (error) {
      toast("Couldn't link the repositories", { description: (error as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="sm" container={document.body} className="flex flex-col gap-4">
        <DialogTitle>GitHub repositories</DialogTitle>
        {/* With nothing to link, the description says why, and where to fix it: one paragraph, no empty block. */}
        <DialogDescription>
          {nothing ? (
            <>
              {status.app ? 'Tack’s GitHub App can’t see any repositories yet.' : 'GitHub isn’t connected yet.'}{' '}
              <Link to="/settings/github" onClick={onClose} className="whitespace-nowrap text-fg-accent hover:underline">
                Open Settings → GitHub
              </Link>
            </>
          ) : (
            <>Linking one brings in its 100 latest pull requests. New pull requests show in Reviews and on the issues they mention, linked or not.</>
          )}
        </DialogDescription>
        {!nothing && (
          <Input
            type="search"
            aria-label="Find a repository"
            placeholder="Find a repository"
            value={query}
            onValueChange={setQuery}
            autoFocus
            className="w-full"
          />
        )}
        {/* As tall as every repository's rows (36px each, up to 320), so the dialog keeps its size while a search narrows them. */}
        {!nothing && status && (
          <div className="-mx-2 flex flex-col overflow-y-auto" style={{ height: Math.min(status.repos.length * 36, 320) }}>
            {shown.length === 0 && <p className="px-3 py-2 text-sm text-pretty text-fg-muted">No repository matches “{query.trim()}”.</p>}
            {shown.map((repo) => {
              const elsewhere = repo.projectId !== null && repo.projectId !== project.id && projects.find((one) => one.id === repo.projectId)
              return (
                <label key={repo.id} className="flex h-9 shrink-0 items-center gap-3 rounded-md px-3 hover:bg-hover">
                  <Checkbox checked={chosen.has(repo.id)} onCheckedChange={(on) => toggle(repo.id, on === true)} />
                  <span className="min-w-0 flex-1 truncate">{repo.fullName}</span>
                  {elsewhere && <span className="shrink-0 text-sm text-fg-muted">{elsewhere.name}</span>}
                </label>
              )
            })}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose render={<Button />}>{nothing ? 'Close' : 'Cancel'}</DialogClose>
          {!nothing && (
            <Button variant="primary" disabled={!status || saving} onClick={save}>
              Save
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
