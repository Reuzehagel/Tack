import { createFileRoute } from '@tanstack/react-router'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls from '@/components/issues/view-controls'
import { me, useIssues } from '@/data/issues'

export const Route = createFileRoute('/_app/my-issues')({ component: MyIssues })

function MyIssues() {
  const issues = useIssues().filter((issue) => issue.assigneeId === me.id)
  return (
    <>
      <PageHeader title="My issues">
        <ViewControls />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList issues={issues} emptyText="Nothing assigned to you." />
      </div>
    </>
  )
}
