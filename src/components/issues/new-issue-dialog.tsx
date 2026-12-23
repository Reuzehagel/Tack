import { useMatch, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import Button from '@/design-system/components/button'
import Combobox from '@/design-system/components/combobox'
import { Dialog, DialogContent, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Select from '@/design-system/components/select'
import Textarea from '@/design-system/components/textarea'
import { toast } from '@/design-system/components/toast'
import { type IssueFields, type Priority, type Status, createIssue, issueKey, useProjects } from '@/data/issues'
import { getMe } from '@/data/session'
import { uploadImage } from '@/data/uploads'
import { clearDraft, readDraft, writeDraft } from '@/design-system/kept-drafts'
import { uploading, withoutLostUploads } from '@/design-system/uploading'
import type { NewIssueDefaults } from './new-issue'
import { DueDatePicker } from './due-date'
import { UNASSIGNED, priorityOptions, statusOptions, useAssigneeOptions } from './options'

const blank: IssueFields = {
  title: '',
  description: '',
  status: 'todo',
  priority: 'none',
  assigneeId: null,
  parentNumber: null,
  projectId: 1,
  dueDate: null,
}

// The last draft that wasn't created or canceled, whether the dialog closed on it, the page reloaded or the session ended.
// It's offered back the next time the dialog opens.
const keep = (draft: IssueFields | undefined) => (draft ? writeDraft('new-issue', draft) : clearDraft('new-issue'))
function kept() {
  const draft = readDraft<IssueFields>('new-issue')
  return draft && { ...draft, description: withoutLostUploads(draft.description) }
}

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
  // An archived project takes no new issues: from its page, or a sub-issue of one of its issues, the first open one.
  const projects = useProjects().filter((project) => !project.archived)
  const fromPage = projects.find((project) => project.id === defaults?.projectId)
  // Made on My issues, it's yours, so it shows there.
  const mine = useMatch({ from: '/_app/my-issues', shouldThrow: false }) !== undefined
  const [start] = useState<IssueFields>(() => ({
    ...blank,
    assigneeId: mine ? getMe().id : null,
    ...defaults,
    projectId: fromPage?.id ?? projects[0]?.id ?? 1,
  }))
  const [draft, setDraft] = useState(start)
  const set = (patch: Partial<IssueFields>) => setDraft((current) => ({ ...current, ...patch }))
  const typed = draft.title !== start.title || draft.description !== start.description

  const title = useRef<HTMLInputElement>(null)
  const [offered, setOffered] = useState(kept)
  const restore = (kept: IssueFields) => {
    setOffered(undefined)
    // Its project may have been archived since.
    setDraft({ ...kept, projectId: projects.some((project) => project.id === kept.projectId) ? kept.projectId : start.projectId })
    title.current?.focus()
  }
  // Kept as it's typed, over the one offered, which comes back once this one is created, canceled or empty.
  useEffect(() => {
    if (open) keep(typed ? draft : offered)
  }, [open, typed, draft, offered])
  const drop = () => {
    keep(offered)
    onOpenChange(false)
  }

  const [saving, setSaving] = useState(false)

  const create = async () => {
    if (!draft.title.trim() || saving || uploading(draft.description)) return
    setSaving(true)
    let issue
    try {
      issue = await createIssue({ ...draft, title: draft.title.trim(), description: draft.description.trim() })
    } catch (error) {
      // The dialog stays open with the draft, so nothing typed is lost.
      toast('Couldn’t create the issue', { description: (error as Error).message })
      return
    } finally {
      setSaving(false)
    }
    drop()
    toast(`Created ${issue.key}`, {
      description: issue.title,
      action: {
        label: 'View',
        onAction: () => navigate({ to: '/issues/$key', params: { key: issue.key } }),
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form
          // Short enough to fit the window with the dialog's padding, so the fields scroll and the buttons stay in view.
          className="flex max-h-[calc(100dvh-6rem)] flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
        >
          <DialogTitle>{draft.parentNumber ? `New sub-issue of ${issueKey(draft.parentNumber)}` : 'New issue'}</DialogTitle>
          {/* The margin and padding give the fields' outlines room inside the scrolling box. */}
          <div className="-m-1 flex min-h-0 flex-col gap-3 overflow-y-auto p-1">
            <Input
              ref={title}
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
              className="w-full shrink-0"
            />
            <div className="flex flex-wrap gap-2">
              <Select
                label="Project"
                items={projects.map((project) => ({ value: String(project.id), label: project.name }))}
                value={String(draft.projectId)}
                onValueChange={(projectId) => set({ projectId: Number(projectId) })}
                className="w-36"
              />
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
                value={draft.assigneeId ?? UNASSIGNED}
                onValueChange={(id) => set({ assigneeId: id === UNASSIGNED ? null : id })}
                className="w-44"
              />
              <DueDatePicker variant="secondary" value={draft.dueDate} onChange={(dueDate) => set({ dueDate })} />
            </div>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            {offered && !typed && (
              <Button variant="ghost" onClick={() => restore(offered)} className="mr-auto">
                Restore draft
              </Button>
            )}
            <Button onClick={drop}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!draft.title.trim() || saving || uploading(draft.description)}>
              Create issue
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
