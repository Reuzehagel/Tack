import type { ReactNode } from 'react'
import IssueLabel from './issue-label'
import Combobox from '@/design-system/components/combobox'
import Select from '@/design-system/components/select'
import { type Issue, type Priority, type Status, updateIssue } from '@/data/issues'
import { UNASSIGNED, priorityOptions, statusOptions, useAssigneeOptions } from './options'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-sm text-fg-muted">{title}</h2>
      {children}
    </section>
  )
}

// Linear-style: each value is its own control, its icon saying which property it is.
export default function IssueProperties({ issue }: { issue: Issue }) {
  const assigneeOptions = useAssigneeOptions()
  return (
    <div className="flex flex-col gap-6">
      <Section title="Properties">
        <div className="-mx-2 flex flex-col items-start">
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
        </div>
      </Section>
      <Section title="Labels">
        <div className="flex flex-wrap gap-1.5">
          {issue.labels.length > 0 ? (
            issue.labels.map((label) => <IssueLabel key={label} name={label} />)
          ) : (
            <span className="text-fg-muted">None</span>
          )}
        </div>
      </Section>
    </div>
  )
}
