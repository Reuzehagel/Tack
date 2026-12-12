import { createFileRoute } from '@tanstack/react-router'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import { useIssues } from '@/data/issues'
import { getMe } from '@/data/session'

export const Route = createFileRoute('/_app/my-issues')({ component: MyIssues })

function MyIssues() {
  const issues = useIssues().filter((issue) => issue.assigneeId === getMe().id)
  return (
    <>
      <PageHeader title="My issues">
        <ViewControls issues={issues} />
      </PageHeader>
      <FilterBar issues={issues} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList issues={issues} emptyText="Nothing assigned to you." />
      </div>
    </>
  )
}
