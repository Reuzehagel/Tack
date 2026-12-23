import type { ReactNode } from 'react'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import type { Issue } from '@/data/issues'
import { useView } from '@/data/view'

// A page that lists issues, like All issues or a project's: `issues` before the view's filters, which count and narrow
// them. `actions` follow the header's controls; `children` sit between the filters and the list, and `lead` scrolls with
// the list, above it; the calendar goes without it, as it shows the same issues on their days.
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
  emptyText: ReactNode
  actions?: ReactNode
  children?: ReactNode
  lead?: ReactNode
}) {
  const { layout } = useView()
  return (
    <>
      <PageHeader title={title}>
        <ViewControls issues={issues} />
        {actions}
      </PageHeader>
      <FilterBar issues={issues} />
      {children}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {layout !== 'calendar' && lead}
        <IssueList issues={issues} emptyText={emptyText} />
      </div>
    </>
  )
}
