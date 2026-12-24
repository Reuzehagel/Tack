import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback, useState } from 'react'
import { messageHash } from '@/data/inbox'
import { issueKey, useIssueByKey } from '@/data/issues'
import { useInboxRows } from './-inbox-rows'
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
  // J and K go through the list beside it, each opening its issue where a click on its row would.
  const { questions, entries = [] } = useInboxRows(archived)
  const hashes = new Map<number, string | undefined>()
  for (const { id, issueNumber } of questions) if (!hashes.has(issueNumber)) hashes.set(issueNumber, `comment-${id}`)
  for (const entry of entries) hashes.set(entry.latest.issue.number, messageHash(entry))
  const order = [...hashes.keys()]
  // Answering its question takes the open issue off the list. It keeps its place, so J goes on to the row that followed it.
  const number = useIssueByKey(key)?.number
  const index = number === undefined ? -1 : order.indexOf(number)
  const [place, setPlace] = useState(0)
  if (index !== -1 && index !== place) setPlace(index)
  if (number !== undefined && index === -1) order.splice(place, 0, number)
  const within = {
    order,
    open: (next: number) => navigate({ to: '/inbox/$key', params: { key: issueKey(next) }, search: true, hash: hashes.get(next) }),
  }
  // Keyed, so the feed scrolls to the comment a row points at each time another one opens.
  return <IssuePage key={key} issueKey={key} moved={moved} within={within} onClose={() => navigate({ to: '/inbox', search: true })} />
}
