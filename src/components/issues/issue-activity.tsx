import {
  ArrowUpIcon,
  ChevronUpDownIcon,
  ClipboardIcon,
  EllipsisHorizontalIcon,
  FaceSmileIcon,
  LinkIcon,
  PencilIcon,
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
} from '@heroicons/react/16/solid'
import { type FormEvent, Fragment, type ReactNode, useEffect, useId, useState } from 'react'
import { type IssueEvent, addComment, deleteComment, editComment, toggleReaction, useActivity } from '@/data/activity'
import { type Issue, usePeople } from '@/data/issues'
import { getMe } from '@/data/session'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import Separator from '@/design-system/components/separator'
import Textarea from '@/design-system/components/textarea'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import { copy } from './copy'
import { emojiName, reactionEmoji } from './emoji'
import { useNewIssue } from './new-issue'
import { priorityLabels, statusLabels } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

type Change = Exclude<IssueEvent, { kind: 'comment' }>
type Comment = Extract<IssueEvent, { kind: 'comment' }>
type Name = (id: string | null) => string
// The feed in blocks: each comment on its own, and each run of changes between comments together.
type Block = { comment: Comment } | { changes: Change[] }

// A run longer than this folds into one "Show N events" line.
const FOLD_AFTER = 3

const list = new Intl.ListFormat('en', { type: 'conjunction' })
const fullDate = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

const Value = ({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>

// "Bug, Design and Docs", with each name emphasized.
const names = (items: string[]) =>
  list.formatToParts(items).map((part, index) => (part.type === 'element' ? <Value key={index}>{part.value}</Value> : part.value))

// The full date shows on hover, in the app's own tooltip.
const Time = ({ iso }: { iso: string }) => (
  <Tooltip>
    <TooltipTrigger render={<time dateTime={iso} />}>{timeAgo(iso)}</TooltipTrigger>
    <TooltipContent>{fullDate.format(new Date(iso))}</TooltipContent>
  </Tooltip>
)

const labelDiff = (event: Extract<Change, { kind: 'labels' }>) => ({
  added: event.to.filter((label) => !event.from.includes(label)),
  removed: event.from.filter((label) => !event.to.includes(label)),
})

// What a change did, said after the name of who did it. null when it changed nothing worth saying.
function describe(event: Change, name: Name): ReactNode {
  switch (event.kind) {
    case 'created':
      return 'created the issue'
    case 'status':
      return (
        <>
          changed status from <Value>{statusLabels[event.from]}</Value> to <Value>{statusLabels[event.to]}</Value>
        </>
      )
    case 'priority':
      if (event.from === 'none') return <>set priority to <Value>{priorityLabels[event.to]}</Value></>
      if (event.to === 'none') return <>removed priority <Value>{priorityLabels[event.from]}</Value></>
      return (
        <>
          changed priority from <Value>{priorityLabels[event.from]}</Value> to <Value>{priorityLabels[event.to]}</Value>
        </>
      )
    case 'assignee':
      if (!event.to) return <>unassigned <Value>{name(event.from)}</Value></>
      if (!event.from) return <>assigned the issue to <Value>{name(event.to)}</Value></>
      return (
        <>
          reassigned the issue from <Value>{name(event.from)}</Value> to <Value>{name(event.to)}</Value>
        </>
      )
    case 'labels': {
      const { added, removed } = labelDiff(event)
      const word = (labels: string[]) => (labels.length === 1 ? 'label' : 'labels')
      if (added.length && removed.length) return <>added {names(added)} and removed {names(removed)}</>
      if (added.length) return <>added {word(added)} {names(added)}</>
      if (removed.length) return <>removed {word(removed)} {names(removed)}</>
      return null
    }
  }
}

function blocks(events: IssueEvent[]): Block[] {
  const result: Block[] = []
  for (const event of events) {
    if (event.kind === 'comment') {
      if (event.parentId === null) result.push({ comment: event })
    }
    else if (event.kind === 'labels' && !labelDiff(event).added.length && !labelDiff(event).removed.length) continue
    else {
      const last = result.at(-1)
      if (last && 'changes' in last) last.changes.push(event)
      else result.push({ changes: [event] })
    }
  }
  return result
}

// "Show 7 events: changed status, priority and labels"
function summary(changes: Change[]) {
  const fields = [...new Set(changes.flatMap((change) => (change.kind === 'created' ? [] : [change.kind])))]
  const what = [changes.some((change) => change.kind === 'created') && 'created the issue', fields.length > 0 && `changed ${list.format(fields)}`]
  return `Show ${changes.length} events: ${list.format(what.filter((part) => typeof part === 'string'))}`
}

// The icon column: 20px wide, on the panel color so the run's line passes behind it.
const IconSlot = ({ children }: { children: ReactNode }) => (
  <span className="relative flex size-5 shrink-0 items-center justify-center bg-panel">{children}</span>
)

function ChangeLine({ event, name }: { event: Change; name: Name }) {
  const icon =
    event.kind === 'status' ? (
      <StatusIcon status={event.to} />
    ) : event.kind === 'priority' ? (
      <PriorityIcon priority={event.to} />
    ) : event.userId ? (
      <Avatar name={name(event.userId)} size="sm" />
    ) : (
      <PlusIcon aria-hidden="true" className="size-3.5 text-fg-subtle" />
    )
  return (
    <li className="flex items-start gap-2 py-0.5 text-sm text-fg-muted">
      <IconSlot>{icon}</IconSlot>
      <p className="min-w-0 py-px">
        {event.userId ? (
          <>
            <Value>{name(event.userId)}</Value> {describe(event, name)}
          </>
        ) : event.kind === 'created' ? (
          'The issue was created'
        ) : (
          describe(event, name)
        )}
        <span aria-hidden="true"> · </span>
        <Time iso={event.createdAt} />
      </p>
    </li>
  )
}

// A run of changes, joined by a line through their icons. A long run starts folded into one line.
function ChangeRun({ changes, name }: { changes: Change[]; name: Name }) {
  const [open, setOpen] = useState(false)
  const folded = changes.length > FOLD_AFTER && !open
  return (
    <li className="relative">
      {!folded && changes.length > 1 && (
        <span aria-hidden="true" className="absolute top-3 bottom-3 left-2.5 w-px -translate-x-1/2 bg-edge-strong" />
      )}
      {folded ? (
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="-ml-1">
          <ChevronUpDownIcon aria-hidden="true" />
          {summary(changes)}
        </Button>
      ) : (
        <ol>
          {changes.map((event) => (
            <ChangeLine key={event.id} event={event} name={name} />
          ))}
        </ol>
      )}
    </li>
  )
}

// Picks an emoji to react with; a search narrows the grid by name.
function ReactionPicker({ comment, number }: { comment: Comment; number: number }) {
  const [query, setQuery] = useState('')
  const matches = reactionEmoji.filter(([, label]) => label.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Popover onOpenChange={(open) => open || setQuery('')}>
      <Tooltip>
        <TooltipTrigger render={<PopoverTrigger render={<Button variant="ghost" size="sm" aria-label="Add reaction" />} />}>
          <FaceSmileIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Add reaction</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" initialFocus="[aria-label='Search emoji']" className="flex w-72 flex-col gap-2">
        <PopoverTitle className="sr-only">Add reaction</PopoverTitle>
        <Input aria-label="Search emoji" placeholder="Search emoji…" value={query} onValueChange={setQuery} className="w-full" />
        {matches.length === 0 ? (
          <p className="py-4 text-center text-fg-muted">No emoji match.</p>
        ) : (
          <div role="group" aria-label="Emoji" className="grid grid-cols-8 gap-0.5">
            {matches.map(([emoji, label]) => (
              <PopoverClose
                key={emoji}
                render={<Button variant="ghost" aria-label={label} />}
                onClick={() => toggleReaction(number, comment.id, emoji, getMe().id)}
              >
                <span className="text-base">{emoji}</span>
              </PopoverClose>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

// One pill per emoji, in the order they were first used, with a count. Yours is pressed; pressing toggles it.
function Reactions({ comment, number, name }: { comment: Comment; number: number; name: Name }) {
  const byEmoji = new Map<string, string[]>()
  for (const { emoji, userId } of comment.reactions) byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), userId])
  if (byEmoji.size === 0) return null
  const me = getMe().id
  return (
    <div className="flex flex-wrap gap-1">
      {[...byEmoji].map(([emoji, people]) => (
        <Tooltip key={emoji}>
          <TooltipTrigger
            render={
              <Button
                variant="tag"
                size="sm"
                aria-pressed={people.includes(me)}
                onClick={() => toggleReaction(number, comment.id, emoji, me)}
              />
            }
          >
            <span>{emoji}</span>
            <span className="tabular-nums">{people.length}</span>
          </TooltipTrigger>
          <TooltipContent>
            {list.format(people.map(name))} reacted with {emojiName(emoji)}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

// One comment or reply: who and when, its text (or the edit box), its reactions and its actions.
function CommentEntry({ comment, number, name, replies = 0 }: { comment: Comment; number: number; name: Name; replies?: number }) {
  const author = name(comment.userId)
  const mine = comment.userId === getMe().id
  const newIssue = useNewIssue()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(comment.body)
  const [confirming, setConfirming] = useState(false)

  const save = async () => {
    if (draft.trim() === comment.body || (draft.trim() && (await editComment(number, comment.id, draft)))) setEditing(false)
  }

  return (
    // A copied link to this comment lands here, and the outline flashes so you can see which one it was.
    <div
      id={`comment-${comment.id}`}
      className="flex scroll-mt-4 flex-col gap-1.5 rounded-lg px-3 py-2.5 outline-2 -outline-offset-2 outline-transparent transition-[outline-color] duration-1000 ease-out data-highlighted:outline-accent data-highlighted:duration-150"
    >
      <div className="flex h-5 items-center gap-2 text-sm">
        <Avatar name={author} size="sm" />
        <span className="font-medium text-fg">{author}</span>
        <span className="text-fg-muted">
          <Time iso={comment.createdAt} />
          {comment.editedAt && (
            <>
              {' '}
              <Tooltip>
                <TooltipTrigger render={<span />}>(edited)</TooltipTrigger>
                <TooltipContent>Edited {fullDate.format(new Date(comment.editedAt))}</TooltipContent>
              </Tooltip>
            </>
          )}
        </span>
        <span className="ml-auto flex">
          <ReactionPicker comment={comment} number={number} />
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="sm" aria-label="Comment actions" />}>
              <EllipsisHorizontalIcon aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              {mine && (
                <MenuItem
                  onSelect={() => {
                    setDraft(comment.body)
                    setEditing(true)
                  }}
                >
                  <PencilIcon aria-hidden="true" />
                  Edit
                </MenuItem>
              )}
              <MenuItem onSelect={() => copy(comment.body, 'comment')}>
                <ClipboardIcon aria-hidden="true" />
                Copy text
              </MenuItem>
              <MenuItem
                onSelect={() => copy(new URL(`/issues/${number}#comment-${comment.id}`, window.location.origin).href, 'link to comment')}
              >
                <LinkIcon aria-hidden="true" />
                Copy link to comment
              </MenuItem>
              <MenuItem onSelect={() => newIssue({ description: comment.body })}>
                <PencilSquareIcon aria-hidden="true" />
                New issue from comment
              </MenuItem>
              {mine && (
                <>
                  <MenuSeparator />
                  <MenuItem onSelect={() => setConfirming(true)}>
                    <TrashIcon aria-hidden="true" />
                    Delete…
                  </MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>
        </span>
      </div>
      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
          className="flex flex-col gap-2"
        >
          <Textarea
            aria-label="Edit comment"
            autoFocus
            value={draft}
            onValueChange={setDraft}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setEditing(false)
              } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                save()
              }
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Save
            </Button>
          </div>
        </form>
      ) : (
        <p className="text-base break-words whitespace-pre-wrap text-fg">{comment.body}</p>
      )}
      <Reactions comment={comment} number={number} name={name} />
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent size="sm" className="flex flex-col gap-4">
          <DialogTitle>Delete this comment?</DialogTitle>
          <DialogDescription>
            {replies > 0
              ? `It's deleted for everyone with its ${replies === 1 ? 'reply' : `${replies} replies`}, and can't be restored.`
              : "It's deleted for everyone and can't be restored."}
          </DialogDescription>
          <div className="flex justify-end gap-2">
            <DialogClose render={<Button />}>Cancel</DialogClose>
            <DialogClose render={<Button variant="danger" onClick={() => deleteComment(number, comment.id)} />}>Delete comment</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// A comment with its replies, one card, ending in a box to reply.
function CommentThread({ comment, replies, number, name }: { comment: Comment; replies: Comment[]; number: number; name: Name }) {
  return (
    <li>
      <Card variant="raised" padding="none" className="-mx-3">
        <CommentEntry comment={comment} number={number} name={name} replies={replies.length} />
        {replies.map((reply) => (
          <Fragment key={reply.id}>
            <Separator />
            <CommentEntry comment={reply} number={number} name={name} />
          </Fragment>
        ))}
        <Separator />
        <Composer number={number} parentId={comment.id} label="Reply" placeholder="Leave a reply…" />
      </Card>
    </li>
  )
}

// A box that posts a comment, or a reply to parentId. Ctrl+Enter (⌘Enter on a Mac) posts it too.
function Composer({ number, parentId = null, label, placeholder }: { number: number; parentId?: number | null; label: string; placeholder: string }) {
  const [draft, setDraft] = useState('')
  const [posting, setPosting] = useState(false)

  const post = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!draft.trim() || posting) return
    setPosting(true)
    if (await addComment(number, draft, parentId)) setDraft('')
    setPosting(false)
  }

  return (
    <form onSubmit={post} className={parentId ? 'flex items-end' : 'flex flex-col'}>
      <Textarea
        variant="plain"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onValueChange={setDraft}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            post()
          }
        }}
        className="flex-1"
      />
      <div className="flex justify-end px-1.5 pb-1.5">
        <Tooltip shortcut="Mod+Enter">
          <TooltipTrigger render={<Button type="submit" variant="ghost" size="sm" aria-label={parentId ? 'Post reply' : 'Post comment'} />}>
            <ArrowUpIcon aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>
            {parentId ? 'Post reply' : 'Post comment'}
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
      </div>
    </form>
  )
}

// The issue's history and conversation, oldest first, with a box to add a comment at the end.
export default function IssueActivity({ issue }: { issue: Issue }) {
  const events = useActivity(issue.number, issue.updatedAt)
  const people = usePeople()
  const heading = useId()
  const name: Name = (id) => people.find((person) => person.id === id)?.name ?? 'Someone'
  const loaded = events !== undefined

  // A copied comment link ends in #comment-<id>. The feed arrives after the page, so once it's there, scroll to the
  // comment and flash it; again whenever the hash changes, as when the link is pasted on this same page.
  useEffect(() => {
    if (!loaded) return
    const show = () => {
      if (!window.location.hash.startsWith('#comment-')) return
      const target = document.getElementById(window.location.hash.slice(1))
      if (!target) return
      target.scrollIntoView({ block: 'center' })
      target.dataset.highlighted = ''
      window.setTimeout(() => delete target.dataset.highlighted, 1200)
    }
    show()
    window.addEventListener('hashchange', show)
    return () => window.removeEventListener('hashchange', show)
  }, [loaded])

  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <Separator />
      <h2 id={heading} className="text-sm font-medium text-fg">
        Activity
      </h2>
      {events && (
        <ol className="flex flex-col gap-3">
          {blocks(events).map((block) =>
            'comment' in block ? (
              <CommentThread
                key={block.comment.id}
                comment={block.comment}
                replies={events.filter((event): event is Comment => event.kind === 'comment' && event.parentId === block.comment.id)}
                number={issue.number}
                name={name}
              />
            ) : (
              <ChangeRun key={block.changes[0]!.id} changes={block.changes} name={name} />
            ),
          )}
        </ol>
      )}
      <Card variant="raised" padding="none" className="-mx-3">
        <Composer number={issue.number} label="Comment" placeholder="Leave a comment…" />
      </Card>
    </section>
  )
}
