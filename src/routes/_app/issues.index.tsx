import { createFileRoute } from '@tanstack/react-router'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls from '@/components/issues/view-controls'
import { useIssues } from '@/data/issues'

export const Route = createFileRoute('/_app/issues/')({ component: Issues })

function Issues() {
  const issues = useIssues()
  return (
    <>
      <PageHeader title="All issues">
        <ViewControls issues={issues} />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList issues={issues} emptyText="No issues yet. Press C to create one." />
      </div>
    </>
  )
}
