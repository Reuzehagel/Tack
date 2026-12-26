import { PlusIcon } from '@heroicons/react/16/solid'
import { useId } from 'react'
import Button from '@/design-system/components/button'
import { type Issue, isCompleted, useIssuesNear } from '@/data/issues'
import IssueLink from './issue-link'
import { useNewIssue } from './new-issue'

// An issue's sub-issues and how many are finished, and a button that opens the new-issue dialog for another.
export default function SubIssues({ issue }: { issue: Issue }) {
  const subIssues = useIssuesNear(issue.number).filter((other) => other.parentNumber === issue.number)
  const finished = subIssues.filter(isCompleted).length
  const newIssue = useNewIssue()
  const heading = useId()

  return (
    <section aria-labelledby={subIssues.length ? heading : undefined} className="flex flex-col gap-1.5">
      {subIssues.length > 0 && (
        <>
          <div className="flex items-baseline gap-2">
            <h2 id={heading} className="text-sm text-fg-muted">
              Sub-issues
            </h2>
            <span aria-hidden="true" className="text-sm text-fg-muted tabular-nums">
              {finished}/{subIssues.length}
            </span>
            <span className="sr-only">
              {finished} of {subIssues.length} finished
            </span>
          </div>
          <ul className="-mx-2 flex flex-col">
            {subIssues.map((subIssue) => (
              <li key={subIssue.number}>
                <IssueLink issue={subIssue} />
              </li>
            ))}
          </ul>
        </>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => newIssue({ parentNumber: issue.number, projectId: issue.projectId })}
        className="-mx-2 self-start"
      >
        <PlusIcon aria-hidden="true" />
        Add sub-issue
      </Button>
    </section>
  )
}
