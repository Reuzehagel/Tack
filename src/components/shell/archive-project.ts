import { toast } from '@/design-system/components/toast'
import { type Project, updateProject } from '@/data/issues'

// Archiving needs no dialog: its toast undoes it.
export function archiveProject(project: Project, archived: boolean) {
  updateProject(project.id, { archived }).then(
    () =>
      toast(archived ? `${project.name} archived` : `${project.name} unarchived`, {
        description: archived ? 'It left the sidebar. Its issues stay at their links and in search.' : undefined,
        action: { label: 'Undo', onAction: () => archiveProject(project, !archived) },
      }),
    (error: Error) => toast(archived ? 'Couldn’t archive the project' : 'Couldn’t unarchive the project', { description: error.message }),
  )
}
