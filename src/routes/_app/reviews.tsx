import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import PageHeader from '@/components/issues/page-header'
import PullRequestList from '@/components/issues/pull-request-list'
import { type ListedPullRequest, listPullRequests } from '@/data/github'
import { getMe } from '@/data/session'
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
  useEffect(() => {
    listPullRequests().then(setPullRequests, (error: Error) => toast('Couldn’t load the pull requests', { description: error.message }))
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
        <PullRequestList
          pullRequests={shown}
          empty={
            all ? (
              <>
                No pull requests yet. They arrive once{' '}
                <Link to="/settings/github" className="text-fg-accent hover:underline">
                  Tack’s GitHub App
                </Link>{' '}
                is installed on your repositories.
              </>
            ) : (
              'None of your pull requests yet. Yours show here once your GitHub account is linked in Preferences → Connections.'
            )
          }
        />
      </div>
    </>
  )
}
