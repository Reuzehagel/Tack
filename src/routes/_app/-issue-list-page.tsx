import type { ReactNode } from 'react'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import type { Issue } from '@/data/issues'
import { type ListPage, ListPageContext, useView } from '@/data/view'

// A page that lists issues, like All issues or a project's: `issues` before the view's filters, which count and narrow
// them. `actions` follow the header's controls; `children` sit between the filters and the list, and `lead` scrolls with
// the list, above it; the calendar goes without it, as it shows the same issues on their days. `page` is whose filters
// it takes.
export default function IssueListPage({ page, ...props }: { page: ListPage } & ContentProps) {
  return (
    <ListPageContext value={page}>
      <Content {...props} />
    </ListPageContext>
  )
}

type ContentProps = {
  title: string
  issues: Issue[]
  emptyText: ReactNode
  actions?: ReactNode
  children?: ReactNode
  lead?: ReactNode
}

function Content({ title, issues, emptyText, actions, children, lead }: ContentProps) {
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
