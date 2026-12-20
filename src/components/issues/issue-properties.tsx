import { FolderIcon, MinusCircleIcon, PlusIcon, QueueListIcon, TagIcon, XMarkIcon } from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import Combobox, { MultiCombobox } from '@/design-system/components/combobox'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import Select from '@/design-system/components/select'
import { toast } from '@/design-system/components/toast'
import { type Issue, type Priority, type Status, createLabel, updateIssue, useIssues, useProjects, withSubIssues } from '@/data/issues'
import { clearFilters, noFilters, setView } from '@/data/view'
import { DueDatePicker } from './due-date'
import { dueState } from './list-view'
import { AgentHeard } from './agent-heard'
import { UNASSIGNED, priorityOptions, statusOptions, useAssigneeOptions, useIssueOptions, useLabelColor, useLabelOptions } from './options'

const NO_PARENT = 'none'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-sm text-balance text-fg-muted">{title}</h2>
      {children}
    </section>
  )
}

// One of the issue's labels; it opens a menu to see every issue with it, or take it off this one.
function LabelPill({ issue, name }: { issue: Issue; name: string }) {
  const navigate = useNavigate()
  const labelColor = useLabelColor()

  return (
    <Menu>
      <MenuTrigger render={<Button variant="tag" size="sm" className="max-w-full" />}>
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', labelColor(name))} />
        <span className="truncate">{name}</span>
      </MenuTrigger>
      <MenuContent>
        <MenuItem
          onSelect={() => {
            setView((current) => ({ ...clearFilters(current), filters: { ...noFilters, labels: [name] } }))
            navigate({ to: '/issues' })
          }}
        >
          <QueueListIcon aria-hidden="true" />
          View labeled issues
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => updateIssue(issue.number, { labels: issue.labels.filter((label) => label !== name) })}>
          <XMarkIcon aria-hidden="true" />
          Remove label
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

// Linear-style: each value is its own control, its icon saying which property it is.
export default function IssueProperties({ issue }: { issue: Issue }) {
  const assigneeOptions = useAssigneeOptions()
  const labelOptions = useLabelOptions()
  // An issue can't sit under itself or under anything below it.
  const parentOptions = [
    { value: NO_PARENT, label: 'No parent issue', icon: <MinusCircleIcon className="text-fg-subtle" /> },
    ...useIssueOptions(withSubIssues(useIssues(), issue.number)),
  ]
  // Archived projects take no issues, but the one it's in shows as its value.
  const projectOptions = useProjects()
    .filter((project) => !project.archived || project.id === issue.projectId)
    .map((project) => ({ value: String(project.id), label: project.name, icon: <FolderIcon /> }))
  const hasLabels = issue.labels.length > 0
  // The label list opens beside this row, whose top stays put while pills come, go and wrap.
  const [labelRow, setLabelRow] = useState<HTMLDivElement | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <Section title="Properties">
        <div className="-mx-2 flex flex-col items-start">
          {/* Moving it gives it its new project's next number; its old key keeps leading to it. */}
          <Select
            variant="ghost"
            label="Project"
            items={projectOptions}
            value={String(issue.projectId)}
            onValueChange={(projectId) => updateIssue(issue.number, { projectId: Number(projectId) })}
          />
          <Select
            variant="ghost"
            label="Status"
            items={statusOptions}
            value={issue.status}
            onValueChange={(status) => updateIssue(issue.number, { status: status as Status })}
          />
          <Select
            variant="ghost"
            label="Priority"
            items={priorityOptions}
            value={issue.priority}
            onValueChange={(priority) => updateIssue(issue.number, { priority: priority as Priority })}
          />
          <Combobox
            variant="ghost"
            label="Assignee"
            items={assigneeOptions}
            value={issue.assigneeId ?? UNASSIGNED}
            onValueChange={(id) => updateIssue(issue.number, { assigneeId: id === UNASSIGNED ? null : id })}
          />
          <AgentHeard issue={issue} className="pb-1 pl-8" />
          <Combobox
            variant="ghost"
            label="Parent issue"
            items={parentOptions}
            value={issue.parentNumber === null ? NO_PARENT : String(issue.parentNumber)}
            onValueChange={(value) => updateIssue(issue.number, { parentNumber: value === NO_PARENT ? null : Number(value) })}
            emptyText="No issues match"
          />
          <DueDatePicker
            variant="ghost"
            value={issue.dueDate}
            state={dueState(issue)}
            onChange={(dueDate) => updateIssue(issue.number, { dueDate })}
          />
        </div>
      </Section>
      <Section title="Labels">
        <div ref={setLabelRow} className="flex flex-wrap items-center gap-1.5">
          {issue.labels.map((name) => (
            <LabelPill key={name} issue={issue} name={name} />
          ))}
          <MultiCombobox
            label="Labels"
            triggerLabel="Change or add labels"
            variant={hasLabels ? 'icon' : 'ghost'}
            shortcut="l"
            anchor={labelRow}
            items={labelOptions}
            value={issue.labels}
            onValueChange={(labels) => updateIssue(issue.number, { labels })}
            onCreate={async (name) => {
              try {
                const label = await createLabel(name)
                await updateIssue(issue.number, { labels: [...issue.labels, label.name] })
              } catch (error) {
                toast(`Couldn’t create ${name}`, { description: (error as Error).message })
              }
            }}
            emptyText="No labels match"
            className={hasLabels ? undefined : '-mx-2'}
          >
            {hasLabels ? (
              <PlusIcon aria-hidden="true" />
            ) : (
              <>
                <TagIcon aria-hidden="true" />
                <span className="text-fg-muted">Add label</span>
              </>
            )}
          </MultiCombobox>
        </div>
      </Section>
    </div>
  )
}
