import { createFileRoute } from '@tanstack/react-router'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import { useIssues, useProjects } from '@/data/issues'

export const Route = createFileRoute('/_app/issues/')({ component: Issues })

// Archiving a project puts its work out of the way, so All issues leaves it out; its issues stay on the project's page,
// at their links and in ⌘K search.
function Issues() {
  const archived = new Set(useProjects().flatMap((project) => (project.archived ? [project.id] : [])))
  const issues = useIssues().filter((issue) => !archived.has(issue.projectId))
  return (
    <>
      <PageHeader title="All issues">
        <ViewControls issues={issues} />
      </PageHeader>
      <FilterBar issues={issues} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList issues={issues} emptyText="No issues yet. Press C to create one." />
      </div>
    </>
  )
}
