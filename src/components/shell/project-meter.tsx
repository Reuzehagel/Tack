import type { Issue, Project } from '@/data/issues'
import { useShowProgress } from '@/data/progress-setting'
import Meter from '@/design-system/components/meter'
import { projectProgress } from './progress'

// The share of a project's issues that are done; nothing while it has none that count, or with Project
// progress off in Settings → Preferences. `issues` is every project's.
export default function ProjectMeter({
  project,
  issues,
  showDetail,
  className,
}: {
  project: Project
  issues: Issue[]
  showDetail?: boolean
  className?: string
}) {
  const show = useShowProgress()
  if (!show) return null
  const progress = projectProgress(issues.filter((issue) => issue.projectId === project.id))
  if (!progress) return null
  return (
    <Meter
      label={`${project.name} progress`}
      value={progress.percent}
      detail={`${progress.done} of ${progress.total} done`}
      showDetail={showDetail}
      className={className}
    />
  )
}
