import { PlusIcon, UserCircleIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import { type Issue, type Person, statusOrder, useIssuesStatus, usePeople } from '@/data/issues'
import { type ViewOptions, setView, toggleIn, useView } from '@/data/view'
import IssueRow from './issue-row'
import { ordered, priorityOrder, visible } from './list-view'
import { type NewIssueDefaults, useNewIssue } from './new-issue'
import { UNASSIGNED, priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

type Group = { id: string; label: string; icon: ReactNode; issues: Issue[]; defaults: NewIssueDefaults }

function groups(issues: Issue[], grouping: ViewOptions['grouping'], people: Person[]): Group[] {
  if (grouping === 'status') {
    return statusOrder.map((status) => ({
      id: `status:${status}`,
      label: statusLabels[status],
      icon: <StatusIcon status={status} />,
      issues: issues.filter((issue) => issue.status === status),
      defaults: { status },
    }))
  }
  if (grouping === 'priority') {
    return priorityOrder.map((priority) => ({
      id: `priority:${priority}`,
      label: priorityLabels[priority],
      icon: <PriorityIcon priority={priority} />,
      issues: issues.filter((issue) => issue.priority === priority),
      defaults: { priority },
    }))
  }
  if (grouping === 'assignee') {
    return [
      ...people.map((person) => ({
        id: `assignee:${person.id}`,
        label: person.name,
        icon: <Avatar name={person.name} size="sm" />,
        issues: issues.filter((issue) => issue.assigneeId === person.id),
        defaults: { assignee: person.id },
      })),
      {
        id: `assignee:${UNASSIGNED}`,
        label: 'Unassigned',
        icon: <UserCircleIcon aria-hidden="true" className="size-4 text-fg-subtle" />,
        issues: issues.filter((issue) => issue.assigneeId === null),
        defaults: {},
      },
    ]
  }
  return [{ id: 'all', label: 'All issues', icon: null, issues, defaults: {} }]
}

export default function IssueList({ issues, emptyText }: { issues: Issue[]; emptyText: string }) {
  const view = useView()
  const newIssue = useNewIssue()
  const status = useIssuesStatus()
  const people = usePeople()
  const shown = ordered(visible(issues, view), view.ordering)

  // An empty list only means "no issues" once the server has answered.
  if (status === 'loading') return null
  if (status === 'error') return <p className="px-4 py-12 text-center text-fg-muted">Couldn't load issues. Reload to try again.</p>

  if (shown.length === 0) {
    return <p className="px-4 py-12 text-center text-fg-muted">{issues.length === 0 ? emptyText : 'No issues match these filters.'}</p>
  }

  if (view.grouping === 'none') {
    return (
      <div className="flex flex-col gap-0.5 p-2">
        {shown.map((issue) => (
          <IssueRow key={issue.number} issue={issue} properties={view.properties} />
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 p-2">
      {groups(shown, view.grouping, people)
        .filter((group) => group.issues.length > 0)
        .map((group) => (
          <Collapsible
            key={group.id}
            open={!view.collapsed.includes(group.id)}
            onOpenChange={() => setView((current) => ({ ...current, collapsed: toggleIn(current.collapsed, group.id) }))}
          >
            <div className="flex h-9 items-center gap-2 rounded-md bg-sunken pr-1.5 pl-2 text-sm font-medium text-fg">
              <h2 className="flex min-w-0 flex-1">
                <CollapsibleTrigger className="flex-1">
                  {group.icon}
                  {group.label}
                  <span className="font-normal text-fg-muted tabular-nums">{group.issues.length}</span>
                </CollapsibleTrigger>
              </h2>
              <Button variant="ghost" size="sm" aria-label={`New issue in ${group.label}`} onClick={() => newIssue(group.defaults)}>
                <PlusIcon aria-hidden="true" />
              </Button>
            </div>
            <CollapsiblePanel>
              <div className="flex flex-col gap-0.5 pt-1">
                {group.issues.map((issue) => (
                  <IssueRow key={issue.number} issue={issue} properties={view.properties} />
                ))}
              </div>
            </CollapsiblePanel>
          </Collapsible>
        ))}
    </div>
  )
}
