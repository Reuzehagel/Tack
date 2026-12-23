import { ArchiveBoxArrowDownIcon, ArchiveBoxIcon, CheckIcon, EllipsisHorizontalIcon } from '@heroicons/react/16/solid'
import { Link, Outlet, createFileRoute, useMatch, useNavigate } from '@tanstack/react-router'
import InboxList from '@/components/issues/inbox-list'
import PageHeader from '@/components/issues/page-header'
import QuestionList from '@/components/issues/question-list'
import { archive, archiveAll, inboxEntries, markRead, useInbox, useInboxFailed } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'
import { announce } from '@/design-system/announce'
import Button from '@/design-system/components/button'
import EmptyState from '@/design-system/components/empty-state'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { cn } from '@/design-system/cn'

export const Route = createFileRoute('/_app/inbox')({
  validateSearch: (search: Record<string, unknown>): { archived?: true } => (search.archived === true ? { archived: true } : {}),
  component: Inbox,
})

// The list, and once a row is opened, its issue beside it (/inbox/$key). Below lg, where both don't fit beside the sidebar,
// the issue takes the list's place.
function Inbox() {
  const { archived = false } = Route.useSearch()
  const navigate = useNavigate()
  const open = useMatch({ from: '/_app/inbox/$key', shouldThrow: false })?.params.key
  const notifications = useInbox()
  const failed = useInboxFailed()
  const questions = useMyQuestions()
  const entries = notifications && inboxEntries(notifications).filter((entry) => entry.archived === archived)
  const unread = entries?.filter((entry) => entry.unread).map((entry) => entry.latest.issue.number) ?? []
  const toggle = archived ? 'Show inbox' : 'Show archived'

  // Archiving or restoring the open issue moves on to the next one in the list, as in a mail client.
  const move = (issue: number) => {
    const index = entries?.findIndex((entry) => entry.latest.issue.number === issue) ?? -1
    const key = entries?.[index]?.latest.issue.key
    const opened = key === open
    void archive([issue], !archived).then((saved) => saved && announce(archived ? `${key} moved to the inbox` : `${key} archived`))
    if (!opened) return
    const next = entries?.[index + 1] ?? entries?.[index - 1]
    if (next) navigate({ to: '/inbox/$key', params: { key: next.latest.issue.key }, search: true })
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
        className={cn('flex min-h-0 min-w-0 flex-col', open ? 'w-1/3 min-w-80 border-r border-edge max-lg:hidden 2xl:w-1/4' : 'flex-1')}
      >
        <PageHeader title={archived ? 'Archived' : 'Inbox'} pageTitle={open ? null : undefined}>
          {!!entries?.length && (
            <Tooltip>
              <TooltipTrigger
                render={
                  // Stays, disabled, once all are read, so it keeps the focus of the key that pressed it.
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="Mark all as read"
                    disabled={unread.length === 0}
                    focusableWhenDisabled
                    onClick={() => markRead(unread, true)}
                  />
                }
              >
                <CheckIcon aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent>Mark all as read</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={toggle}
                  aria-pressed={archived}
                  render={<Link to="/inbox" search={archived ? {} : { archived: true }} />}
                />
              }
            >
              <ArchiveBoxIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>{toggle}</TooltipContent>
          </Tooltip>
          {!archived && !!entries?.length && (
            <Menu>
              <MenuTrigger render={<Button size="sm" variant="ghost" aria-label="Inbox actions" />}>
                <EllipsisHorizontalIcon aria-hidden="true" />
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem onSelect={archiveEverything}>
                  <ArchiveBoxArrowDownIcon aria-hidden="true" />
                  Archive all
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </PageHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!archived && !!questions?.length && <QuestionList questions={questions} open={open} />}
          {failed && <EmptyState>Couldn’t load your inbox. Reload to try again.</EmptyState>}
          {entries?.length === 0 && !(!archived && questions?.length) && (
            <EmptyState>
              {archived
                ? 'Nothing archived.'
                : notifications?.length
                  ? 'You’re all caught up.'
                  : 'Nothing yet. Mentions, replies to your comments and changes to issues assigned to you show up here.'}
            </EmptyState>
          )}
          {entries && entries.length > 0 && <InboxList entries={entries} open={open} onArchive={move} />}
        </div>
      </section>
      {open && (
        <div className="flex min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
      )}
    </div>
  )
}
