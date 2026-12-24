import { createFileRoute } from '@tanstack/react-router'
import UpcomingList from '@/components/issues/upcoming-list'
import { useIssues } from '@/data/issues'
import { getMe } from '@/data/session'
import IssueListPage from './-issue-list-page'

export const Route = createFileRoute('/_app/my-issues')({ component: MyIssues })

function MyIssues() {
  const issues = useIssues().filter((issue) => issue.assigneeId === getMe().id)
  return (
    <IssueListPage page="my-issues" title="My issues" issues={issues} emptyText="Nothing assigned to you." lead={<UpcomingList issues={issues} />} />
  )
}
