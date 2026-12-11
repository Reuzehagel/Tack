import { ChevronRightIcon } from '@heroicons/react/16/solid'
import { Link, createFileRoute } from '@tanstack/react-router'
import IssueProperties from '@/components/issues/issue-properties'
import PageHeader from '@/components/issues/page-header'
import { issueKey, useIssue, useIssuesStatus } from '@/data/issues'
import { cn } from '@/design-system/cn'

export const Route = createFileRoute('/_app/issues/$number')({ component: IssueDetail })

function IssueDetail() {
  const { number } = Route.useParams()
  const issue = useIssue(Number(number))
  const status = useIssuesStatus()

  // Until the issues arrive, a missing issue isn't "not found" yet.
  if (!issue && status === 'loading') return <PageHeader title={`TCK-${number}`} />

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
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Content and properties sit side by side in one centered block, so neither drifts to a screen edge. */}
        <div className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-8 md:flex-row md:gap-12 md:px-10 md:py-12">
          <article className="min-w-0 flex-1">
            <h2 className="text-2xl font-semibold text-balance">{issue.title}</h2>
            <p className={cn('mt-4 leading-relaxed whitespace-pre-wrap', !issue.description && 'text-fg-muted')}>
              {issue.description || 'No description.'}
            </p>
          </article>
          <aside aria-label="Issue properties" className="order-first shrink-0 md:order-none md:w-56">
            <IssueProperties issue={issue} />
          </aside>
        </div>
      </div>
    </>
  )
}
