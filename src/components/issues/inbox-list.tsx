import { ArchiveBoxArrowDownIcon, EnvelopeIcon, EnvelopeOpenIcon, InboxArrowDownIcon } from '@heroicons/react/16/solid'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { type InboxEntry, type Notification, markRead, messageHash } from '@/data/inbox'
import { useIssueByKey, useIssues, usePersonName } from '@/data/issues'
import { type Question, withoutAddress } from '@/data/questions'
import { getMe } from '@/data/session'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { markdownText } from '@/design-system/markdown'
import { focusBeside } from '@/design-system/page-focus'
import { useShortcut } from '@/design-system/shortcuts'
import { ChangeIcon, ChangeText } from './describe-event'
import type { Name } from './event-text'
import InboxRow from './inbox-row'
import PersonAvatar from './person-avatar'

const ARCHIVE_KEY = 'e'
const ROW = '[data-inbox-issue]'

const said = (body: string, to: string) => withoutAddress(markdownText(body), to)

// What they said, or did: the name of who did it is on the row's first line.
function whatHappened({ reason, event }: Notification, name: Name): ReactNode {
  if (event.kind === 'comment') return said(event.body, name(getMe().id))
  if (event.kind === 'created') return reason === 'assigned' ? 'created the issue and assigned it to you' : 'created the issue'
  if (event.kind === 'assignee' && reason === 'assigned') return 'assigned the issue to you'
  return <ChangeText event={event} name={name} />
}

type EntryRowProps = { entry: InboxEntry; name: Name; open: boolean; onArchive: (issue: number) => void }

function EntryRow({ entry, name, open, onArchive }: EntryRowProps) {
  const { latest, unread, archived } = entry
  const { issue, event } = latest
  const actions = (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Mark ${issue.key} as ${unread ? 'read' : 'unread'}`}
              onClick={() => markRead([issue.number], unread)}
            />
          }
        >
          {unread ? <EnvelopeOpenIcon aria-hidden="true" /> : <EnvelopeIcon aria-hidden="true" />}
        </TooltipTrigger>
        <TooltipContent>{unread ? 'Mark as read' : 'Mark as unread'}</TooltipContent>
      </Tooltip>
      <Tooltip shortcut={ARCHIVE_KEY}>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label={archived ? `Move ${issue.key} to inbox` : `Archive ${issue.key}`}
              onClick={(event) => {
                // Only from the keyboard (detail 0): after a mouse click E should take the row under the pointer.
                const row = event.currentTarget.closest(ROW)
                if (row && event.detail === 0) focusBeside(row, ROW)
                onArchive(issue.number)
              }}
            />
          }
        >
          {archived ? <InboxArrowDownIcon aria-hidden="true" /> : <ArchiveBoxArrowDownIcon aria-hidden="true" />}
        </TooltipTrigger>
        <TooltipContent>
          {archived ? 'Move to inbox' : 'Archive'}
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
    </>
  )
  return (
    <InboxRow
      issue={issue}
      picture={
        event.userId ? <PersonAvatar id={event.userId} size="lg" /> : event.kind !== 'comment' && <ChangeIcon event={event} calendarSize="size-4" />
      }
      // A due date reached, or a merge on GitHub, has no one in Tack behind it.
      from={event.userId ? name(event.userId) : undefined}
      at={event.createdAt}
      preview={whatHappened(latest, name)}
      strong={unread}
      dot={unread}
      open={open}
      hash={messageHash(entry)}
      actions={actions}
    />
  )
}

// An open question asked of you. Opening it shows the issue at the question, where its options answer it.
function QuestionRow({ question, name, open }: { question: Question; name: Name; open: boolean }) {
  // The issue as the list has it now; the question's own copy of its key and title is as old as the last load.
  const issue = useIssues().find((candidate) => candidate.number === question.issueNumber)
  return (
    <InboxRow
      issue={issue ?? { number: question.issueNumber, key: question.key, title: question.title }}
      picture={<PersonAvatar id={question.askedBy} size="lg" />}
      from={name(question.askedBy)}
      at={question.createdAt}
      preview={said(question.body, name(question.askedOf))}
      strong
      open={open}
      hash={`comment-${question.id}`}
      badge={question.blocking ? <Badge tone="warning">Blocking</Badge> : undefined}
    />
  )
}

type InboxListProps = {
  // Pinned above the rest, from the questions themselves rather than your notifications, so archiving or newer activity
  // never hides one.
  questions: Question[]
  entries: InboxEntry[]
  // The key of the issue showing beside the list, and the URL's hash, which tells two questions on it apart.
  open?: string
  hash?: string
  onArchive: (issue: number) => void
}

// The open questions asked of you, then your notifications, one row per issue, newest first. Opening one shows the issue
// beside the list, at the comment if it's about one.
export default function InboxList({ questions, entries, open, hash, onArchive }: InboxListProps) {
  const name = usePersonName()
  const heading = useId()
  const list = useRef<HTMLDivElement>(null)
  // By number, so moving the open issue to another project, which changes its key, isn't opening another one.
  const issue = useIssueByKey(open ?? '')?.number
  const asked = questions.filter((question) => question.issueNumber === issue)
  const openQuestion = asked.find((question) => `comment-${question.id}` === hash) ?? asked[0]
  // Focus follows what J, K or archiving opens, so E takes the issue on screen; closing it returns to its row. null: open
  // since the page loaded.
  const shown = useRef<number | null | undefined>(open ? null : undefined)
  useEffect(() => {
    if (open && issue === undefined) return
    const before = shown.current
    shown.current = issue
    if (before === null || before === issue) return
    // A row opened from the list has it already.
    if (document.activeElement?.closest('main [aria-current=page]')) return
    list.current?.querySelector<HTMLElement>(`[data-inbox-issue="${issue ?? before}"] a`)?.focus()
  }, [open, issue])
  // E archives the row with focus, or else the one under the pointer, or else the one open, as in Linear. A question
  // stays until it's answered.
  useShortcut(ARCHIVE_KEY, () => {
    const row = document.activeElement?.closest(ROW) ?? document.querySelector(`${ROW}:hover`)
    const target = row instanceof HTMLElement ? Number(row.dataset.inboxIssue) : issue
    if (target === undefined || !entries.some((entry) => entry.latest.issue.number === target)) return
    if (row) focusBeside(row, ROW)
    onArchive(target)
  })
  return (
    <div ref={list} className="flex flex-col gap-2 p-2">
      {questions.length > 0 && (
        <section aria-labelledby={heading}>
          <h2 id={heading} className="px-3 py-1 text-sm font-medium text-fg-muted">
            Needs your answer
          </h2>
          <ul className="flex flex-col gap-0.5">
            {questions.map((question) => (
              <QuestionRow key={question.id} question={question} name={name} open={question === openQuestion} />
            ))}
          </ul>
        </section>
      )}
      {entries.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {entries.map((entry) => (
            <EntryRow key={entry.latest.issue.number} entry={entry} name={name} open={entry.latest.issue.key === open} onArchive={onArchive} />
          ))}
        </ul>
      )}
    </div>
  )
}
