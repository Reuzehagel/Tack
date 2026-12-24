import { ArchiveBoxArrowDownIcon, ArchiveBoxIcon, CheckIcon, EllipsisHorizontalIcon, InboxIcon } from '@heroicons/react/16/solid'
import { Outlet, createFileRoute, useLocation, useMatch, useNavigate } from '@tanstack/react-router'
import InboxList from '@/components/issues/inbox-list'
import PageHeader from '@/components/issues/page-header'
import { archive, archiveAll, markRead, messageHash, useInboxFailed } from '@/data/inbox'
import { announce } from '@/design-system/announce'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import EmptyState from '@/design-system/components/empty-state'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { useInboxRows } from './-inbox-rows'

export const Route = createFileRoute('/_app/inbox')({
  validateSearch: (search: Record<string, unknown>): { archived?: true } => (search.archived === true ? { archived: true } : {}),
  component: Inbox,
})

// The list, and beside it the issue a row opened (/inbox/$key), as in a mail client. The list keeps its width when
// nothing is open, so opening a row moves nothing. Below lg, where both don't fit beside the sidebar, the issue takes
// the list's place.
function Inbox() {
  const { archived = false } = Route.useSearch()
  const navigate = useNavigate()
  const open = useMatch({ from: '/_app/inbox/$key', shouldThrow: false })?.params.key
  const hash = useLocation({ select: (location) => location.hash })
  const failed = useInboxFailed()
  const { questions, entries, everHadAny } = useInboxRows(archived)
  const unread = entries?.filter((entry) => entry.unread).map((entry) => entry.latest.issue.number) ?? []
  const empty = entries?.length === 0 && questions.length === 0

  // Archiving or restoring the open issue moves on to the next one in the list, as in a mail client.
  const move = (issue: number) => {
    const index = entries?.findIndex((entry) => entry.latest.issue.number === issue) ?? -1
    const key = entries?.[index]?.latest.issue.key
    const opened = key === open
    void archive([issue], !archived).then((saved) => saved && announce(archived ? `${key} moved to the inbox` : `${key} archived`))
    if (!opened) return
    const next = entries?.[index + 1] ?? entries?.[index - 1]
    if (next) navigate({ to: '/inbox/$key', params: { key: next.latest.issue.key }, search: true, hash: messageHash(next) })
    else navigate({ to: '/inbox', search: true })
  }

  const archiveEverything = () => {
    if (!entries) return
    const undo = archiveAll(entries)
    if (open) navigate({ to: '/inbox', search: true })
    toast(entries.length === 1 ? 'Archived 1 issue' : `Archived ${entries.length} issues`, { action: { label: 'Undo', onAction: undo } })
  }

  return (
    <div className="flex min-h-0 flex-1">
      <section
        aria-label={archived ? 'Archived' : 'Inbox'}
        className={cn('flex min-h-0 min-w-0 flex-col border-edge max-lg:flex-1 lg:w-88 lg:shrink-0 lg:border-r 2xl:w-96', open && 'max-lg:hidden')}
      >
        <PageHeader title={archived ? 'Archived' : 'Inbox'} pageTitle={open ? null : undefined}>
          <Menu>
            <MenuTrigger render={<Button size="sm" variant="ghost" aria-label="Inbox actions" />}>
              <EllipsisHorizontalIcon aria-hidden="true" />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem disabled={unread.length === 0} onSelect={() => markRead(unread, true)}>
                <CheckIcon aria-hidden="true" />
                Mark all as read
              </MenuItem>
              {!archived && (
                <MenuItem disabled={!entries?.length} onSelect={archiveEverything}>
                  <ArchiveBoxArrowDownIcon aria-hidden="true" />
                  Archive all
                </MenuItem>
              )}
              <MenuSeparator />
              <MenuItem onSelect={() => navigate({ to: '/inbox', search: archived ? {} : { archived: true } })}>
                {archived ? <InboxIcon aria-hidden="true" /> : <ArchiveBoxIcon aria-hidden="true" />}
                {archived ? 'Show inbox' : 'Show archived'}
              </MenuItem>
            </MenuContent>
          </Menu>
        </PageHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {failed && <EmptyState>Couldn’t load your inbox. Reload to try again.</EmptyState>}
          {empty && (
            <EmptyState>
              {archived
                ? 'Nothing archived.'
                : everHadAny
                  ? 'You’re all caught up.'
                  : 'Nothing yet. Mentions, replies to your comments and changes to issues assigned to you show up here.'}
            </EmptyState>
          )}
          <InboxList questions={questions} entries={entries ?? []} open={open} hash={hash} onArchive={move} />
        </div>
      </section>
      <div className={cn('flex min-w-0 flex-1 flex-col', !open && 'justify-center max-lg:hidden')}>
        {open ? <Outlet /> : !!entries && !empty && <EmptyState>No issue open</EmptyState>}
      </div>
    </div>
  )
}
