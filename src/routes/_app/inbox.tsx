import { ArchiveBoxArrowDownIcon, ArchiveBoxIcon, CheckIcon, EllipsisHorizontalIcon } from '@heroicons/react/16/solid'
import { Link, Outlet, createFileRoute, useMatch, useNavigate } from '@tanstack/react-router'
import InboxList from '@/components/issues/inbox-list'
import PageHeader from '@/components/issues/page-header'
import QuestionList from '@/components/issues/question-list'
import { archive, inboxEntries, markRead, useInbox } from '@/data/inbox'
import { useMyQuestions } from '@/data/questions'
import Button from '@/design-system/components/button'
import EmptyState from '@/design-system/components/empty-state'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/design-system/components/menu'
import { toast } from '@/design-system/components/toast'
import { useShortcut } from '@/design-system/shortcuts'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { cn } from '@/design-system/cn'

export const Route = createFileRoute('/_app/inbox')({
  validateSearch: (search: Record<string, unknown>): { archived?: true } => (search.archived === true ? { archived: true } : {}),
  component: Inbox,
})

// The list, and once a row is opened, its issue beside it (/inbox/$key). On a phone the issue takes the screen.
function Inbox() {
  const { archived = false } = Route.useSearch()
  const navigate = useNavigate()
  const open = useMatch({ from: '/_app/inbox/$key', shouldThrow: false })?.params.key
  const notifications = useInbox()
  const questions = useMyQuestions()
  const entries = notifications && inboxEntries(notifications).filter((entry) => entry.archived === archived)
  const unread = entries?.filter((entry) => entry.unread).map((entry) => entry.latest.issue.number) ?? []
  const toggle = archived ? 'Show inbox' : 'Show archived'

  // Archiving or restoring the open issue moves on to the next one in the list, as in a mail client.
  const move = (issue: number) => {
    const index = entries?.findIndex((entry) => entry.latest.issue.number === issue) ?? -1
    const opened = entries?.[index]?.latest.issue.key === open
    archive([issue], !archived)
    if (!opened) return
    const next = entries?.[index + 1] ?? entries?.[index - 1]
    if (next) navigate({ to: '/inbox/$key', params: { key: next.latest.issue.key }, search: true })
    else navigate({ to: '/inbox', search: true })
  }

  // E archives the row with focus, or else the one under the pointer, or else the one open, as in Linear.
  useShortcut(entries?.length ? 'e' : undefined, () => {
    const row = document.activeElement?.closest('[data-inbox-issue]') ?? document.querySelector('[data-inbox-issue]:hover')
    const issue =
      row instanceof HTMLElement ? Number(row.dataset.inboxIssue) : entries?.find((entry) => entry.latest.issue.key === open)?.latest.issue.number
    if (issue !== undefined) move(issue)
  })

  const archiveAll = () => {
    const issues = entries?.map((entry) => entry.latest.issue.number) ?? []
    archive(issues, true)
    if (open) navigate({ to: '/inbox', search: true })
    toast(issues.length === 1 ? 'Archived 1 issue' : `Archived ${issues.length} issues`, {
      action: { label: 'Undo', onAction: () => archive(issues, false) },
    })
  }

  return (
    <div className="flex min-h-0 flex-1">
      <section
        aria-label={archived ? 'Archived' : 'Inbox'}
        className={cn('flex min-h-0 min-w-0 flex-col', open ? 'border-edge max-md:hidden md:w-1/3 md:min-w-80 md:border-r 2xl:w-1/4' : 'flex-1')}
      >
        <PageHeader title={archived ? 'Archived' : 'Inbox'} pageTitle={open ? null : undefined}>
          {unread.length > 0 && (
            <Tooltip>
              <TooltipTrigger render={<Button size="sm" variant="ghost" aria-label="Mark all as read" onClick={() => markRead(unread, true)} />}>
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
                <MenuItem onSelect={archiveAll}>
                  <ArchiveBoxArrowDownIcon aria-hidden="true" />
                  Archive all
                </MenuItem>
              </MenuContent>
            </Menu>
          )}
        </PageHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {!archived && !!questions?.length && <QuestionList questions={questions} open={open} />}
          {entries?.length === 0 && !(!archived && questions?.length) && (
            <EmptyState>
              {archived ? 'Nothing archived.' : 'Nothing yet. Mentions, replies to your comments and changes to issues assigned to you show up here.'}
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
