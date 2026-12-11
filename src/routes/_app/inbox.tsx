import { CheckIcon } from '@heroicons/react/16/solid'
import { createFileRoute } from '@tanstack/react-router'
import InboxList from '@/components/issues/inbox-list'
import PageHeader from '@/components/issues/page-header'
import { inboxEntries, markRead, useInbox } from '@/data/inbox'
import Button from '@/design-system/components/button'

export const Route = createFileRoute('/_app/inbox')({ component: Inbox })

function Inbox() {
  const notifications = useInbox()
  const entries = notifications && inboxEntries(notifications)
  const unread = entries?.filter((entry) => entry.unread).map((entry) => entry.latest.issue.number) ?? []

  return (
    <>
      <PageHeader title="Inbox">
        {unread.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => markRead(unread, true)}>
            <CheckIcon aria-hidden="true" />
            <span>Mark all as read</span>
          </Button>
        )}
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {entries?.length === 0 && (
          <p className="px-4 py-12 text-center text-pretty text-fg-muted">
            Nothing yet. Mentions, replies to your comments and changes to issues assigned to you show up here.
          </p>
        )}
        {entries && entries.length > 0 && <InboxList entries={entries} />}
      </div>
    </>
  )
}
