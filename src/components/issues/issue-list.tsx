import { type Issue, statusOrder } from '@/data/issues'
import IssueRow from './issue-row'
import { statusLabels } from './options'
import StatusIcon from './status-icon'

export default function IssueList({ issues, emptyText }: { issues: Issue[]; emptyText: string }) {
  if (issues.length === 0) {
    return <p className="px-4 py-12 text-center text-fg-muted">{emptyText}</p>
  }

  return (
    <div className="flex flex-col">
      {statusOrder.map((status) => {
        const group = issues.filter((issue) => issue.status === status)
        if (group.length === 0) return null
        return (
          <section key={status} aria-label={statusLabels[status]}>
            <h2 className="flex h-9 items-center gap-2 border-b border-edge bg-sunken px-4 text-sm font-medium text-fg">
              <StatusIcon status={status} />
              {statusLabels[status]}
              <span className="font-normal text-fg-muted tabular-nums">{group.length}</span>
            </h2>
            {group.map((issue) => (
              <IssueRow key={issue.number} issue={issue} />
            ))}
          </section>
        )
      })}
    </div>
  )
}
