import { EllipsisHorizontalIcon, PencilIcon, TrashIcon } from '@heroicons/react/16/solid'
import { type ChangeEvent, useId, useState } from 'react'
import { createLabel, deleteLabel, type Label, type LabelColor, updateLabel, useLabels } from '@/data/issues'
import Button from '@/design-system/components/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Select from '@/design-system/components/select'
import { toast } from '@/design-system/components/toast'
import { fitText } from './fit-text'
import { labelColorOptions } from './options'
import { maxLabel } from '../../../worker/limits'

const issueCount = (count: number) => (count === 0 ? 'No issues' : count === 1 ? '1 issue' : `${count} issues`)

// A label's menu, which edits or deletes it; `uses` is how many issues carry it, for the delete warning.
export function LabelMenu({ label, uses }: { label: Label; uses: number }) {
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)

  return (
    <>
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="sm" aria-label={`${label.name} actions`} />}>
          <EllipsisHorizontalIcon aria-hidden="true" />
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setEditing(true)}>
            <PencilIcon aria-hidden="true" />
            Edit…
          </MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => setDeleting(true)}>
            <TrashIcon aria-hidden="true" />
            Delete…
          </MenuItem>
        </MenuContent>
      </Menu>
      <LabelDialog label={label} open={editing} onOpenChange={setEditing} />
      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Delete the label {label.name}?</DialogTitle>
          <DialogDescription>
            {uses > 0 ? `${issueCount(uses)} will lose it. This can’t be undone.` : 'No issue uses it. This can’t be undone.'}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose
              render={<Button variant="danger" />}
              onClick={() => deleteLabel(label.name).catch((error: Error) => toast(`Couldn’t delete ${label.name}`, { description: error.message }))}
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
  const [error, setError] = useState('')
  const errorId = useId()
  const labels = useLabels()
  // Filled in each time it opens: the label's own name and color, or for a new one the color fewest labels use.
  const [filled, setFilled] = useState(false)
  if (open !== filled) {
    setFilled(open)
    const uses = (color: LabelColor) => labels.filter((one) => one.color === color).length
    setError('')
    setName(label?.name ?? '')
    setColor(label?.color ?? labelColorOptions.map((option) => option.value).sort((a, b) => uses(a) - uses(b))[0]!)
  }
  // Not maxLength, which counts an emoji as two characters or more where the Worker counts code points.
  const changeName = ({ currentTarget: field }: ChangeEvent<HTMLInputElement>) => {
    const next = fitText(name, field.value, field.selectionEnd ?? field.value.length, maxLabel)
    // Set here, or React would set it and move the caret to the end.
    if (next.text !== field.value) {
      field.value = next.text
      field.setSelectionRange(next.caret, next.caret)
    }
    setError('')
    setName(next.text)
  }
  const ready = name.trim() !== '' && !saving

  const save = async () => {
    if (!ready) return
    setSaving(true)
    setError('')
    try {
      if (!label) await createLabel(name.trim(), color)
      else if (name.trim() !== label.name || color !== label.color) await updateLabel(label.name, { name: name.trim(), color })
      onOpenChange(false)
    } catch (error) {
      // The dialog stays open with what was typed, so a taken name can be changed.
      setError((error as Error).message)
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
              <Input
                autoFocus
                placeholder="Bug"
                value={name}
                onChange={changeName}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? errorId : undefined}
                className="w-full"
              />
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
          {error && (
            <p id={errorId} role="alert" className="text-sm text-pretty wrap-anywhere text-fg-danger">
              {error}
            </p>
          )}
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
