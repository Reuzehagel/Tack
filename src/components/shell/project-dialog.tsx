import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { toast } from '@/design-system/components/toast'
import { type Project, createProject, updateProject } from '@/data/issues'
import { projectKey } from '../../../worker/limits'

const inKeyCharacters = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '')

// The key the name suggests until the key is typed in: its first three letters or digits, from a letter on.
const suggestKey = (name: string) =>
  inKeyCharacters(name)
    .replace(/^[0-9]+/, '')
    .slice(0, 3)

// Creates a project and opens its page, or with `project` renames it and changes its key. A new project's draft
// survives Cancel; ProjectDialogs keys the edit, so each open starts from the project as it is.
export default function ProjectDialog({ project, open, onOpenChange }: { project?: Project; open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState(project?.name ?? '')
  const [typedKey, setTypedKey] = useState(project?.key)
  const [saving, setSaving] = useState(false)
  const key = typedKey ?? suggestKey(name)
  const renamed = name.trim() !== project?.name
  const rekeyed = key !== project?.key
  const validKey = projectKey.test(key)
  const ready = name.trim() !== '' && validKey && (renamed || rekeyed) && !saving

  const save = async () => {
    if (!ready) return
    setSaving(true)
    try {
      if (project) {
        await updateProject(project.id, { ...(renamed && { name: name.trim() }), ...(rekeyed && { key }) })
        onOpenChange(false)
      } else {
        const created = await createProject({ name: name.trim(), key })
        onOpenChange(false)
        setName('')
        setTypedKey(undefined)
        navigate({ to: '/projects/$key', params: { key: created.key } })
      }
    } catch (error) {
      // The dialog stays open with what was typed, so a taken key can be changed.
      toast(project ? 'Couldn’t save the project' : 'Couldn’t create the project', { description: (error as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm" container={document.body}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
        >
          <DialogTitle>{project ? 'Edit project' : 'New project'}</DialogTitle>
          <DialogDescription>
            {project && rekeyed && validKey
              ? `${project.key}-1 becomes ${key}-1, and so on. Links to ${project.key} keys keep working.`
              : "Its key starts each of its issues' IDs, like WEB-1."}
          </DialogDescription>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-fg-muted">
              Name
              <Input autoFocus placeholder={project ? undefined : 'Website'} value={name} onValueChange={setName} className="w-full" />
            </label>
            <label className="flex w-24 shrink-0 flex-col gap-1 text-sm text-fg-muted">
              Key
              <Input
                placeholder={project ? undefined : 'WEB'}
                // The longest key projectKey lets through.
                maxLength={5}
                value={key}
                onValueChange={(value) => setTypedKey(inKeyCharacters(value))}
                className="w-full"
              />
            </label>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" disabled={!ready}>
              {project ? 'Save' : 'Create project'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
