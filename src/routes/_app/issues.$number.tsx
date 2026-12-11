import { ChevronRightIcon } from '@heroicons/react/16/solid'
import { Link, createFileRoute } from '@tanstack/react-router'
import IssueProperties from '@/components/issues/issue-properties'
import PageHeader from '@/components/issues/page-header'
import { issueKey, useIssue } from '@/data/issues'

export const Route = createFileRoute('/_app/issues/$number')({ component: IssueDetail })

function IssueDetail() {
  const { number } = Route.useParams()
  const issue = useIssue(Number(number))

  if (!issue) {
    return (
      <>
        <PageHeader title="Issue not found" />
        <p className="px-4 py-12 text-center text-fg-muted">
          There's no issue {number}.{' '}
          <Link to="/issues" className="text-fg-accent hover:underline">
            Back to issues
          </Link>
        </p>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={
          <>
            <Link to="/issues" className="text-fg-muted hover:text-fg">
              Issues
            </Link>
            <ChevronRightIcon aria-hidden="true" className="size-4 text-fg-subtle" />
            <span className="tabular-nums">{issueKey(issue)}</span>
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <article className="min-w-0 flex-1 overflow-y-auto px-10 py-8">
          <h2 className="text-xl font-semibold">{issue.title}</h2>
          <p className="mt-3 whitespace-pre-wrap text-fg-muted">{issue.description || 'No description.'}</p>
        </article>
        <aside aria-label="Properties" className="w-64 shrink-0 overflow-y-auto border-l border-edge p-4">
          <IssueProperties issue={issue} />
        </aside>
      </div>
    </>
  )
}
