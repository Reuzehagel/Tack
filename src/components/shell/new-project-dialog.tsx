import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { toast } from '@/design-system/components/toast'
import { createProject } from '@/data/issues'

// The key the name suggests until the key is typed in: its first three letters or digits, from a letter on.
const suggestKey = (name: string) =>
  name
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^[0-9]+/, '')
    .slice(0, 3)

export default function NewProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [typedKey, setTypedKey] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const key = typedKey ?? suggestKey(name)
  const ready = name.trim() !== '' && /^[A-Z][A-Z0-9]{1,4}$/.test(key) && !saving

  const create = async () => {
    if (!ready) return
    setSaving(true)
    try {
      const project = await createProject({ name: name.trim(), key })
      onOpenChange(false)
      setName('')
      setTypedKey(null)
      navigate({ to: '/projects/$key', params: { key: project.key } })
    } catch (error) {
      // The dialog stays open with what was typed, so a taken key can be changed.
      toast("Couldn't create the project", { description: (error as Error).message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
        >
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>Its key starts each of its issues' IDs, like WEB-1.</DialogDescription>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-fg-muted">
              Name
              <Input autoFocus placeholder="Website" value={name} onValueChange={setName} className="w-full" />
            </label>
            <label className="flex w-24 shrink-0 flex-col gap-1 text-sm text-fg-muted">
              Key
              <Input
                placeholder="WEB"
                maxLength={5}
                value={key}
                onValueChange={(value) => setTypedKey(value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                className="w-full"
              />
            </label>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" disabled={!ready}>
              Create project
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
