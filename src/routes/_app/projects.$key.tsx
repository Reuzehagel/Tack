import { Link, createFileRoute } from '@tanstack/react-router'
import { keyParams } from './-key-params'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls from '@/components/issues/view-controls'
import { useIssues, useIssuesStatus, useProjects } from '@/data/issues'

export const Route = createFileRoute('/_app/projects/$key')({ params: keyParams, component: ProjectIssues })

function ProjectIssues() {
  const { key } = Route.useParams()
  const project = useProjects().find((one) => one.key === key)
  const issues = useIssues().filter((issue) => issue.projectId === project?.id)
  const status = useIssuesStatus()

  if (!project && status === 'loading') return <PageHeader title={key} />

  if (!project) {
    return (
      <>
        <PageHeader title="Project not found" />
        <p className="px-4 py-12 text-center text-pretty text-fg-muted">
          There’s no project with the key {key}.{' '}
          <Link to="/issues" className="text-fg-accent hover:underline">
            Back to all issues
          </Link>
        </p>
      </>
    )
  }

  return (
    <>
      <PageHeader title={project.name}>
        <ViewControls issues={issues} />
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList issues={issues} emptyText={`No issues in ${project.name} yet. Press C to create one.`} />
      </div>
    </>
  )
}
