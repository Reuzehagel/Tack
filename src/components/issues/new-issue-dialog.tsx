import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import Button from '@/design-system/components/button'
import Combobox from '@/design-system/components/combobox'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Select from '@/design-system/components/select'
import Textarea from '@/design-system/components/textarea'
import { toast } from '@/design-system/components/toast'
import { type Priority, type Status, createIssue, issueKey } from '@/data/issues'
import { uploadImage } from '@/data/uploads'
import type { NewIssueDefaults } from './new-issue'
import { UNASSIGNED, priorityOptions, statusOptions, useAssigneeOptions } from './options'

const blank = { title: '', description: '', status: 'todo' as Status, priority: 'none' as Priority, assignee: UNASSIGNED, parentNumber: null as number | null }

export default function NewIssueDialog({
  open,
  onOpenChange,
  defaults,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaults?: NewIssueDefaults
}) {
  const navigate = useNavigate()
  const assigneeOptions = useAssigneeOptions()
  const [draft, setDraft] = useState({ ...blank, ...defaults })
  const set = (patch: Partial<typeof blank>) => setDraft((current) => ({ ...current, ...patch }))

  const [saving, setSaving] = useState(false)

  const create = async () => {
    if (!draft.title.trim() || saving) return
    setSaving(true)
    let issue
    try {
      issue = await createIssue({
        title: draft.title.trim(),
        description: draft.description.trim(),
        status: draft.status,
        priority: draft.priority,
        assigneeId: draft.assignee === UNASSIGNED ? null : draft.assignee,
        parentNumber: draft.parentNumber,
      })
    } catch (error) {
      // The dialog stays open with the draft, so nothing typed is lost.
      toast("Couldn't create the issue", { description: (error as Error).message })
      return
    } finally {
      setSaving(false)
    }
    setDraft(blank)
    onOpenChange(false)
    toast(`Created ${issueKey(issue)}`, {
      description: issue.title,
      action: {
        label: 'View',
        onAction: () => navigate({ to: '/issues/$number', params: { number: String(issue.number) } }),
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <DialogContent size="lg">
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
        >
          <DialogTitle>{draft.parentNumber ? `New sub-issue of ${issueKey({ number: draft.parentNumber })}` : 'New issue'}</DialogTitle>
          <Input
            autoFocus
            aria-label="Title"
            placeholder="Issue title"
            value={draft.title}
            onValueChange={(title) => set({ title })}
            className="w-full"
          />
          <Textarea
            aria-label="Description"
            placeholder="Add a description…"
            value={draft.description}
            onValueChange={(description) => set({ description })}
            uploadImage={uploadImage}
            className="w-full"
          />
          <div className="flex flex-wrap gap-2">
            <Select
              label="Status"
              items={statusOptions}
              value={draft.status}
              onValueChange={(status) => set({ status: status as Status })}
              className="w-36"
            />
            <Select
              label="Priority"
              items={priorityOptions}
              value={draft.priority}
              onValueChange={(priority) => set({ priority: priority as Priority })}
              className="w-36"
            />
            <Combobox
              label="Assignee"
              items={assigneeOptions}
              value={draft.assignee}
              onValueChange={(assignee) => set({ assignee })}
              className="w-44"
            />
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <Button type="submit" variant="primary" disabled={!draft.title.trim() || saving}>
              Create issue
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
