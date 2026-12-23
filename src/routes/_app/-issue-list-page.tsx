import type { ReactNode } from 'react'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import type { Issue } from '@/data/issues'

// A page that lists issues, like All issues or a project's: `issues` before the view's filters, which count and narrow
// them. `actions` follow the header's controls; `children` sit between the filters and the list, and `lead` scrolls with
// the list, above it.
export default function IssueListPage({
  title,
  issues,
  emptyText,
  actions,
  children,
  lead,
}: {
  title: string
  issues: Issue[]
  emptyText: string
  actions?: ReactNode
  children?: ReactNode
  lead?: ReactNode
}) {
  return (
    <>
      <PageHeader title={title}>
        <ViewControls issues={issues} />
        {actions}
      </PageHeader>
      <FilterBar issues={issues} />
      {children}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {lead}
        <IssueList issues={issues} emptyText={emptyText} />
      </div>
    </>
  )
}
