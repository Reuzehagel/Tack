import { ArchiveBoxIcon, EllipsisHorizontalIcon } from '@heroicons/react/16/solid'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import { archiveProject } from '@/components/shell/archive-project'
import { type ProjectAction, ProjectDialogs, ProjectMenuItems } from '@/components/shell/project-actions'
import ProjectMeter from '@/components/shell/project-meter'
import { useIssues, useIssuesStatus, useProjectByKey } from '@/data/issues'
import Button from '@/design-system/components/button'
import EmptyState from '@/design-system/components/empty-state'
import { Menu, MenuContent, MenuTrigger } from '@/design-system/components/menu'
import IssueListPage from './-issue-list-page'
import { keyParams } from './-key-params'

export const Route = createFileRoute('/_app/projects/$key')({ params: keyParams, component: ProjectIssues })

function ProjectIssues() {
  const { key } = Route.useParams()
  const navigate = useNavigate()
  const project = useProjectByKey(key)
  const issues = useIssues().filter((issue) => issue.projectId === project?.id)
  const status = useIssuesStatus()
  const [dialog, setDialog] = useState<ProjectAction>(null)
  // A key it had before (an old link, or this page when its key changed) shows its key now.
  useEffect(() => {
    if (project && project.key !== key) navigate({ to: '/projects/$key', params: { key: project.key }, replace: true })
  }, [project, key, navigate])

  if (!project && status === 'loading') return <PageHeader title={key} />

  if (!project) {
    return (
      <>
        <PageHeader title="Project not found" />
        <EmptyState>
          There’s no project with the key {key}.{' '}
          <Link to="/issues" className="text-fg-accent hover:underline">
            Back to all issues
          </Link>
        </EmptyState>
      </>
    )
  }

  return (
    <IssueListPage
      page={`project-${project.id}`}
      title={project.name}
      issues={issues}
      emptyText={
        project.archived ? (
          `No issues in ${project.name}.`
        ) : (
          <>
            No issues in {project.name} yet. <span className="pointer-coarse:hidden">Press C to create one.</span>
          </>
        )
      }
      actions={
        <Menu>
          <MenuTrigger render={<Button variant="ghost" aria-label="Project actions" />}>
            <EllipsisHorizontalIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end">
            <ProjectMenuItems project={project} open={setDialog} />
          </MenuContent>
        </Menu>
      }
    >
      <ProjectDialogs project={project} dialog={dialog} onClose={() => setDialog(null)} />
      <div className="shrink-0 border-b border-edge px-4 py-2 empty:hidden">
        <ProjectMeter project={project} issues={issues} showDetail className="max-w-80" />
      </div>
      {project.archived && (
        <div className="flex shrink-0 items-center gap-2 border-b border-edge px-4 py-2 text-fg-muted">
          <ArchiveBoxIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="flex-1 text-pretty">Archived: left out of the sidebar, All issues and new issues.</span>
          <Button size="sm" onClick={() => archiveProject(project, false)}>
            Unarchive
          </Button>
        </div>
      )}
    </IssueListPage>
  )
}
