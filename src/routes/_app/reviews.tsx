import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import PullRequestList from '@/components/issues/pull-request-list'
import { type ListedPullRequest, getGitHub, listPullRequests } from '@/data/github'
import { getMe } from '@/data/session'
import EmptyState from '@/design-system/components/empty-state'
import { SegmentedControl, SegmentedControlItem } from '@/design-system/components/segmented-control'
import { toast } from '@/design-system/components/toast'

// Pull requests from every repository Tack's GitHub App sees, as in Linear: the ones you opened, or everyone's (?all).
export const Route = createFileRoute('/_app/reviews')({
  validateSearch: (search: Record<string, unknown>): { all?: true } => (search.all === true ? { all: true } : {}),
  component: Reviews,
})

function Reviews() {
  const { all } = Route.useSearch()
  const navigate = useNavigate()
  const [pullRequests, setPullRequests] = useState<ListedPullRequest[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    listPullRequests().then(setPullRequests, (error: Error) => {
      setFailed(true)
      toast('Couldn’t load the pull requests', { description: error.message })
    })
  }, [])
  const me = getMe().id
  const shown = all ? pullRequests : pullRequests?.filter((pr) => pr.authorId === me)

  return (
    <>
      <PageHeader title="Reviews">
        <SegmentedControl
          aria-label="Whose pull requests"
          value={all ? 'all' : 'created'}
          onValueChange={(value) => navigate({ to: '/reviews', search: value === 'all' ? { all: true } : {}, replace: true })}
        >
          <SegmentedControlItem value="created">Created</SegmentedControlItem>
          <SegmentedControlItem value="all">All</SegmentedControlItem>
        </SegmentedControl>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed && <EmptyState>Couldn’t load pull requests. Reload to try again.</EmptyState>}
        <PullRequestList
          pullRequests={shown}
          empty={
            pullRequests?.length ? (
              <NoneOfYours />
            ) : (
              <>
                No pull requests yet. They arrive once{' '}
                <Link to="/settings/github" className="text-fg-accent hover:underline">
                  Tack’s GitHub App
                </Link>{' '}
                is installed on your repositories.
              </>
            )
          }
        />
      </div>
    </>
  )
}

// Everyone else has pull requests: either your GitHub account isn't linked, so Tack can't tell which are yours, or it is.
function NoneOfYours() {
  const [linked, setLinked] = useState(true)
  useEffect(() => {
    getGitHub().then(
      ({ githubLogin }) => setLinked(githubLogin !== null),
      () => {},
    )
  }, [])
  if (linked) return 'None of your pull requests yet.'
  return (
    <>
      To see the pull requests you opened,{' '}
      {/* A page load: the shell reads ?preferences= as it starts, as when GitHub's sign-in sends the browser back. */}
      <a href="/reviews?preferences=connections" className="text-fg-accent hover:underline">
        link your GitHub account
      </a>
      .
    </>
  )
}
