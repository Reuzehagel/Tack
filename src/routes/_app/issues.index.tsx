import { createFileRoute } from '@tanstack/react-router'
import { useIssues, useProjects } from '@/data/issues'
import IssueListPage from './-issue-list-page'

export const Route = createFileRoute('/_app/issues/')({ component: Issues })

// Archiving a project puts its work out of the way, so All issues leaves it out; its issues stay on the project's page,
// at their links and in ⌘K search.
function Issues() {
  const archived = new Set(useProjects().flatMap((project) => (project.archived ? [project.id] : [])))
  const issues = useIssues().filter((issue) => !archived.has(issue.projectId))
  return (
    <IssueListPage
      page="issues"
      title="All issues"
      issues={issues}
      emptyText={
        <>
          No issues yet. <span className="pointer-coarse:hidden">Press C to create one.</span>
        </>
      }
    />
  )
}
