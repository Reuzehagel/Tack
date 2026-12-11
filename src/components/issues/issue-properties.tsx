import type { ReactNode } from 'react'
import Badge from '@/design-system/components/badge'
import Combobox from '@/design-system/components/combobox'
import Select from '@/design-system/components/select'
import { type Issue, type Priority, type Status, updateIssue } from '@/data/issues'
import { UNASSIGNED, assigneeOptions, priorityOptions, statusOptions } from './options'

function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">{children}</dd>
    </div>
  )
}

export default function IssueProperties({ issue }: { issue: Issue }) {
  return (
    <dl className="flex flex-col gap-4">
      <Property label="Status">
        <Select
          label="Status"
          items={statusOptions}
          value={issue.status}
          onValueChange={(status) => updateIssue(issue.number, { status: status as Status })}
          className="w-full"
        />
      </Property>
      <Property label="Priority">
        <Select
          label="Priority"
          items={priorityOptions}
          value={issue.priority}
          onValueChange={(priority) => updateIssue(issue.number, { priority: priority as Priority })}
          className="w-full"
        />
      </Property>
      <Property label="Assignee">
        <Combobox
          label="Assignee"
          items={assigneeOptions}
          value={issue.assigneeId ?? UNASSIGNED}
          onValueChange={(id) => updateIssue(issue.number, { assigneeId: id === UNASSIGNED ? null : id })}
          className="w-full"
        />
      </Property>
      <Property label="Labels">
        {issue.labels.length > 0 ? (
          issue.labels.map((label) => <Badge key={label}>{label}</Badge>)
        ) : (
          <span className="text-fg-muted">None</span>
        )}
      </Property>
    </dl>
  )
}
