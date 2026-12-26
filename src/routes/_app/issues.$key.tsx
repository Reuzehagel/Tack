import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'
import { openIssue } from '@/data/issues'
import IssuePage from './-issue-page'
import { keyParams } from './-key-params'

export const Route = createFileRoute('/_app/issues/$key')({
  params: keyParams,
  loader: ({ params }) => openIssue(params.key),
  component: IssueDetail,
})

function IssueDetail() {
  const { key } = Route.useParams()
  const navigate = useNavigate()
  const moved = useCallback(
    (to: string) => navigate({ to: '/issues/$key', params: { key: to }, hash: (hash) => hash ?? '', replace: true }),
    [navigate],
  )
  return <IssuePage issueKey={key} moved={moved} />
}
