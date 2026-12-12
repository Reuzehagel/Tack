import { EllipsisHorizontalIcon, PencilIcon, TrashIcon } from '@heroicons/react/16/solid'
import { useState } from 'react'
import { createLabel, deleteLabel, type Label, type LabelColor, updateLabel, useIssues, useLabels } from '@/data/issues'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Select from '@/design-system/components/select'
import { toast } from '@/design-system/components/toast'
import { labelColorOptions, useLabelColor } from './options'

const issueCount = (count: number) => (count === 0 ? 'No issues' : count === 1 ? '1 issue' : `${count} issues`)

// Every label with its color and how many issues use it; each one's menu edits or deletes it.
export default function LabelList({ labels }: { labels: Label[] }) {
  const issues = useIssues()
  const labelColor = useLabelColor()
  const [editing, setEditing] = useState<Label>()
  const [deleting, setDeleting] = useState<Label>()
  const uses = (name: string) => issues.filter((issue) => issue.labels.includes(name)).length

  return (
    <>
      <ul className="flex flex-col gap-0.5 p-2">
        {labels.map((label) => (
          <li key={label.name} className="flex h-10 items-center gap-3 rounded-md pr-1 pl-3 hover:bg-hover">
            <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full', labelColor(label.name))} />
            <span className="min-w-0 flex-1 truncate">{label.name}</span>
            <span className="shrink-0 text-sm text-fg-muted tabular-nums">{issueCount(uses(label.name))}</span>
            <Menu>
              <MenuTrigger render={<Button variant="ghost" size="sm" aria-label={`${label.name} actions`} />}>
                <EllipsisHorizontalIcon aria-hidden="true" />
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={() => setEditing(label)}>
                  <PencilIcon aria-hidden="true" />
                  Edit…
                </MenuItem>
                <MenuSeparator />
                <MenuItem onSelect={() => setDeleting(label)}>
                  <TrashIcon aria-hidden="true" />
                  Delete…
                </MenuItem>
              </MenuContent>
            </Menu>
          </li>
        ))}
      </ul>
      <LabelDialog label={editing} open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)} />
      <Dialog open={deleting !== undefined} onOpenChange={(open) => !open && setDeleting(undefined)}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Delete the label {deleting?.name}?</DialogTitle>
          <DialogDescription>
            {deleting && uses(deleting.name) > 0
              ? `${issueCount(uses(deleting.name))} will lose it. This can't be undone.`
              : "No issue uses it. This can't be undone."}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose
              render={<Button variant="danger" />}
              onClick={() =>
                deleteLabel(deleting!.name).catch((error: Error) => toast(`Couldn't delete ${deleting!.name}`, { description: error.message }))
              }
            >
              Delete label
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

// Creates a label, or with `label` renames it and changes its color.
export function LabelDialog({ label, open, onOpenChange }: { label?: Label; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<LabelColor>('gray')
  const [saving, setSaving] = useState(false)
  const labels = useLabels()
  // Filled in each time it opens: the label's own name and color, or for a new one the color fewest labels use.
  const [filled, setFilled] = useState(false)
  if (open !== filled) {
    setFilled(open)
    const uses = (color: LabelColor) => labels.filter((one) => one.color === color).length
    setName(label?.name ?? '')
    setColor(label?.color ?? labelColorOptions.map((option) => option.value).sort((a, b) => uses(a) - uses(b))[0]!)
  }
  const ready = name.trim() !== '' && !saving

  const save = async () => {
    if (!ready) return
    setSaving(true)
    try {
      if (!label) await createLabel(name.trim(), color)
      else if (name.trim() !== label.name || color !== label.color) await updateLabel(label.name, { name: name.trim(), color })
      onOpenChange(false)
    } catch (error) {
      // The dialog stays open with what was typed, so a taken name can be changed.
      toast(label ? `Couldn't save ${label.name}` : "Couldn't create the label", { description: (error as Error).message })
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
            save()
          }}
        >
          <DialogTitle>{label ? 'Edit label' : 'New label'}</DialogTitle>
          <DialogDescription className="sr-only">A label’s name and the color of its dot.</DialogDescription>
          <div className="flex gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-fg-muted">
              Name
              <Input autoFocus placeholder="Bug" maxLength={40} value={name} onValueChange={setName} className="w-full" />
            </label>
            <div className="flex w-32 shrink-0 flex-col gap-1 text-sm text-fg-muted">
              <span aria-hidden="true">Color</span>
              <Select
                label="Color"
                items={labelColorOptions}
                value={color}
                onValueChange={(value) => setColor(value as LabelColor)}
                className="w-full"
              />
            </div>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" disabled={!ready}>
              {label ? 'Save' : 'Create label'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
