import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'
import { inboxEntries, useInbox } from '@/data/inbox'
import IssuePage from './-issue-page'
import { keyParams } from './-key-params'

// The issue opened from the Inbox, beside the list.
export const Route = createFileRoute('/_app/inbox/$key')({ params: keyParams, component: InboxIssue })

function InboxIssue() {
  const { key } = Route.useParams()
  const { archived = false } = Route.useSearch()
  const navigate = useNavigate()
  const moved = useCallback(
    (to: string) => navigate({ to: '/inbox/$key', params: { key: to }, search: true, hash: (hash) => hash ?? '', replace: true }),
    [navigate],
  )
  // J and K go through the list beside it.
  const notifications = useInbox()
  const shown = inboxEntries(notifications ?? [])
    .filter((entry) => entry.archived === archived)
    .map((entry) => entry.latest.issue)
  const within = {
    order: shown.map((issue) => issue.number),
    open: (number: number) => {
      const next = shown.find((issue) => issue.number === number)
      if (next) navigate({ to: '/inbox/$key', params: { key: next.key }, search: true })
    },
  }
  // Keyed, so the feed scrolls to the comment a row points at each time another one opens.
  return <IssuePage key={key} issueKey={key} moved={moved} within={within} onClose={() => navigate({ to: '/inbox', search: true })} />
}
