import { ArchiveBoxIcon, EllipsisHorizontalIcon } from '@heroicons/react/16/solid'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { keyParams } from './-key-params'
import Button from '@/design-system/components/button'
import { Menu, MenuContent, MenuTrigger } from '@/design-system/components/menu'
import IssueList from '@/components/issues/issue-list'
import PageHeader from '@/components/issues/page-header'
import ViewControls, { FilterBar } from '@/components/issues/view-controls'
import { archiveProject } from '@/components/shell/archive-project'
import { type ProjectDialog, ProjectDialogs, ProjectMenuItems } from '@/components/shell/project-actions'
import { useIssues, useIssuesStatus, useProjects } from '@/data/issues'
import EmptyState from '@/design-system/components/empty-state'

export const Route = createFileRoute('/_app/projects/$key')({ params: keyParams, component: ProjectIssues })

function ProjectIssues() {
  const { key } = Route.useParams()
  const navigate = useNavigate()
  const project = useProjects().find((one) => one.key === key || one.formerKeys.includes(key))
  const issues = useIssues().filter((issue) => issue.projectId === project?.id)
  const status = useIssuesStatus()
  const [dialog, setDialog] = useState<ProjectDialog>(null)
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
    <>
      <PageHeader title={project.name}>
        <ViewControls issues={issues} />
        <Menu>
          <MenuTrigger render={<Button variant="ghost" aria-label="Project actions" />}>
            <EllipsisHorizontalIcon aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end">
            <ProjectMenuItems project={project} open={setDialog} />
          </MenuContent>
        </Menu>
      </PageHeader>
      <FilterBar issues={issues} />
      <ProjectDialogs project={project} dialog={dialog} onClose={() => setDialog(null)} />
      {project.archived && (
        <div className="flex shrink-0 items-center gap-2 border-b border-edge px-4 py-2 text-fg-muted">
          <ArchiveBoxIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="flex-1 text-pretty">Archived: left out of the sidebar, All issues and new issues.</span>
          <Button size="sm" onClick={() => archiveProject(project, false)}>
            Unarchive
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <IssueList
          issues={issues}
          emptyText={project.archived ? `No issues in ${project.name}.` : `No issues in ${project.name} yet. Press C to create one.`}
        />
      </div>
    </>
  )
}
