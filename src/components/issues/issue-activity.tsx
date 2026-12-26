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
  QuestionMarkCircleIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/16/solid'
import { type FormEvent, Fragment, type ReactNode, createContext, memo, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { type IssueEvent, type QuestionState, addComment, deleteComment, editComment, toggleReaction, useActivity } from '@/data/activity'
import { type Issue, type Person, issueKey, usePeople } from '@/data/issues'
import { draftSent, setDraft, useDraft } from '@/data/drafts'
import { answerQuestion, withdrawQuestion } from '@/data/questions'
import { getMe } from '@/data/session'
import { uploadImage } from '@/data/uploads'
import PersonAvatar from './person-avatar'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import Card from '@/design-system/components/card'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/design-system/components/dialog'
import Input from '@/design-system/components/input'
import Markdown from '@/design-system/components/markdown'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/design-system/components/menu'
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import Separator from '@/design-system/components/separator'
import Textarea from '@/design-system/components/textarea'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import { uploading } from '@/design-system/uploading'
import { copy } from './copy'
import { emojiName, reactionEmoji } from './emoji'
import { useNewIssue } from './new-issue'
import { ChangeIcon, ChangeText, Time, Value } from './describe-event'
import { type Change, type Name, fullDate, labelDiff } from './event-text'
import QuestionOptions from './question-options'
import { useNear } from './use-near'

type Comment = Extract<IssueEvent, { kind: 'comment' }>
// The feed in blocks: each comment on its own, and each run of changes between comments together.
type Block = { comment: Comment } | { changes: Change[] }

// Everyone with an account, for what the feed draws. Each reload of the issues brings the list as a new array, so reading
// it from the store here would draw every comment again when any issue changed.
const People = createContext<Person[]>([])

// The people list, the same array until someone in it changes.
function useSamePeople() {
  const latest = usePeople()
  const [people, setPeople] = useState(latest)
  if (people === latest || JSON.stringify(people) === JSON.stringify(latest)) return people
  setPeople(latest)
  return latest
}

const useMentionable = () =>
  useContext(People).map((person) => ({ value: person.id, label: person.name, avatarUrl: person.avatarUrl, agent: person.agent }))

// Which comment a button is for, after its name, since every comment has the same ones.
const commentName = (comment: Comment, name: Name) => `${name(comment.userId)}’s comment, ${timeAgo(comment.createdAt)}`

// The relative times a comment shows ("2m ago"). Given to what shows them, which is only drawn again when what it's given
// changes, so they move on.
const agoOf = ({ createdAt, question }: Comment) =>
  [createdAt, question?.answer?.at, question?.withdrawnAt].map((at) => (at ? timeAgo(at) : '')).join()

const FOLD_AFTER = 3

const list = new Intl.ListFormat('en', { type: 'conjunction' })

function blocks(events: IssueEvent[]): Block[] {
  const result: Block[] = []
  for (const event of events) {
    if (event.kind === 'comment') {
      if (event.parentId === null) result.push({ comment: event })
    } else if (event.kind === 'labels' && !labelDiff(event).added.length && !labelDiff(event).removed.length) continue
    else {
      const last = result.at(-1)
      if (last && 'changes' in last) last.changes.push(event)
      else result.push({ changes: [event] })
    }
  }
  return result
}

// Each comment's replies, by its id.
function repliesOf(events: IssueEvent[]) {
  const replies = new Map<number, Comment[]>()
  for (const event of events) {
    if (event.kind === 'comment' && event.parentId !== null) replies.set(event.parentId, [...(replies.get(event.parentId) ?? []), event])
  }
  return replies
}

// "Show 7 events: changed status, priority and labels"
function summary(changes: Change[]) {
  const fields = [
    ...new Set(
      changes.flatMap((change) =>
        change.kind === 'created' || change.kind === 'due'
          ? []
          : [
              change.kind === 'pr-merged' || change.kind === 'pr-moved'
                ? 'status'
                : change.kind.startsWith('pr-')
                  ? 'pull requests'
                  : change.kind.replace('-', ' '),
            ],
      ),
    ),
  ]
  const what = [changes.some((change) => change.kind === 'created') && 'created the issue', fields.length > 0 && `changed ${list.format(fields)}`]
  return `Show ${changes.length} events: ${list.format(what.filter((part) => typeof part === 'string'))}`
}

// The icon column: 20px wide, on the panel color so the run's line passes behind it.
const IconSlot = ({ children }: { children: ReactNode }) => (
  <span className="relative flex size-5 shrink-0 items-center justify-center bg-panel">{children}</span>
)

function ChangeLine({ event, name }: { event: Change; name: Name }) {
  return (
    <li className="flex items-start gap-2 py-0.5 text-sm text-fg-muted">
      <IconSlot>
        <ChangeIcon
          event={event}
          calendarSize="size-3.5"
          fallback={event.userId ? <PersonAvatar id={event.userId} size="xs" /> : <PlusIcon aria-hidden="true" className="size-3.5 text-fg-subtle" />}
        />
      </IconSlot>
      {/* A div, not a p: the time's tooltip renders its popup in place, and a div can't sit inside a p. */}
      <div className="min-w-0 py-px text-pretty wrap-anywhere">
        {event.userId ? (
          <>
            <Value>{name(event.userId)}</Value> <ChangeText event={event} name={name} links />
          </>
        ) : event.kind === 'created' ? (
          'The issue was created'
        ) : (
          <ChangeText event={event} name={name} links />
        )}
        <span aria-hidden="true"> · </span>
        <Time iso={event.createdAt} />
      </div>
    </li>
  )
}

// A run of changes, joined by a line through their icons. A long run starts folded into one line.
function ChangeRun({ changes, name }: { changes: Change[]; name: Name }) {
  const [open, setOpen] = useState(false)
  const folded = changes.length > FOLD_AFTER && !open
  return (
    <li className="relative">
      {!folded && changes.length > 1 && <span aria-hidden="true" className="absolute top-3 bottom-3 left-2.5 w-px -translate-x-1/2 bg-edge-strong" />}
      {folded ? (
        // The summary wraps on a phone instead of widening the page; the chevron stays by its first line.
        <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="-ml-1 h-auto items-start">
          <ChevronUpDownIcon aria-hidden="true" className="my-1" />
          <span className="py-1 text-left whitespace-normal">{summary(changes)}</span>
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
function ReactionPicker({ comment, number, name }: { comment: Comment; number: number; name: Name }) {
  const [query, setQuery] = useState('')
  const matches = reactionEmoji.filter(([, label]) => label.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Popover onOpenChange={(open) => open || setQuery('')}>
      <Tooltip>
        <TooltipTrigger
          render={<PopoverTrigger render={<Button variant="ghost" size="sm" aria-label={`Add reaction to ${commentName(comment, name)}`} />} />}
        >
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
              <Button variant="tag" size="sm" aria-pressed={people.includes(me)} onClick={() => toggleReaction(number, comment.id, emoji, me)} />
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

// Reads how to open the dialog only while its menu is open: the app shell gives a new function each time an issue changes,
// which would draw every comment again.
function NewIssueItem({ description }: { description: string }) {
  const newIssue = useNewIssue()
  return (
    <MenuItem onSelect={() => newIssue({ description })}>
      <PencilSquareIcon aria-hidden="true" />
      New issue from comment
    </MenuItem>
  )
}

// Who answered a question, or withdrew it, and when.
function Done({ what, who, at, name }: { what: string; who: string | null; at: string; name: Name }) {
  return (
    <span>
      {what} <Value>{name(who)}</Value>
      <span aria-hidden="true"> · </span>
      <Time iso={at} />
    </span>
  )
}

// Who answered a question and when. One an agent relayed from a chat says so, so it never reads as the person's click.
function Answered({ question, what, name }: { question: QuestionState; what: string; name: Name }) {
  const answer = question.answer!
  if (!answer.relayedBy) return <Done what={what} who={question.askedOf} at={answer.at} name={name} />
  return (
    <span>
      <Value>{name(question.askedOf)}</Value> answered in chat (relayed by <Value>{name(answer.relayedBy)}</Value>)<span aria-hidden="true"> · </span>
      <Time iso={answer.at} />
    </span>
  )
}

// One comment or reply: who and when, its text (or the edit box), its reactions and its actions. A question also
// shows who it's for, its options and its answer; onWriteOwn opens the reply box to answer it. Its actions, most of what
// it costs to draw, wait until it's near the screen; the rest is always there, at the same height, to find and link to.
const CommentEntry = memo(function CommentEntry({
  comment,
  number,
  name,
  replies = 0,
  onWriteOwn = () => {},
}: {
  comment: Comment
  number: number
  name: Name
  ago: string
  replies?: number
  onWriteOwn?: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const near = useNear(box)
  const author = name(comment.userId)
  // Not PersonAvatar, which reads the list from the store.
  const person = useContext(People).find((one) => one.id === comment.userId)
  const mine = comment.userId === getMe().id
  const question = comment.question
  const withdrawable = question && !question.answer && !question.withdrawnAt && [question.askedBy, question.askedOf].includes(getMe().id)
  const mentionable = useMentionable()
  // An edit left unsaved, by a reload or a session that ended, opens again with its text but doesn't take the focus.
  const key = `edit-comment-${comment.id}`
  const kept = useDraft(key)
  const [editing, setEditing] = useState<false | 'picked' | 'kept'>(mine && kept !== '' && 'kept')
  const [draft, setText] = useState(kept || comment.body)
  const [confirming, setConfirming] = useState(false)

  const form = useRef<HTMLFormElement>(null)
  const actions = useRef<HTMLButtonElement>(null)
  const ready = draft.trim() !== '' && !uploading(draft)

  // Focus goes back to the menu that Edit was picked from, unless it has moved on.
  const stopEditing = () => {
    if (form.current?.contains(document.activeElement)) actions.current?.focus()
    setDraft(key, '')
    setEditing(false)
  }
  const save = async () => {
    if (ready && (draft.trim() === comment.body || (await editComment(number, comment.id, draft)))) stopEditing()
  }

  return (
    // A copied link to this comment lands here, and the outline flashes so you can see which one it was.
    <div
      ref={box}
      id={`comment-${comment.id}`}
      className="flex scroll-mt-4 flex-col gap-1.5 rounded-lg px-3 py-2.5 outline-2 -outline-offset-2 outline-transparent transition-[outline-color] duration-1000 ease-out data-highlighted:outline-accent data-highlighted:duration-150"
    >
      <div className="flex h-5 items-center gap-2 text-sm whitespace-nowrap">
        <Avatar name={author} src={person?.avatarUrl} agent={person?.agent} size="sm" />
        <span title={author} className="min-w-0 truncate font-medium text-fg">
          {author}
        </span>
        <span className="text-fg-muted">
          <Time iso={comment.createdAt} />
          {comment.editedAt && (
            <>
              {' '}
              <Tooltip type="label">
                <TooltipTrigger render={<span />}>(edited)</TooltipTrigger>
                <TooltipContent>Edited {fullDate.format(new Date(comment.editedAt))}</TooltipContent>
              </Tooltip>
            </>
          )}
        </span>
        <span className="ml-auto flex shrink-0">
          {near && (
            <>
              <ReactionPicker comment={comment} number={number} name={name} />
              <Menu>
                <MenuTrigger
                  ref={actions}
                  render={<Button variant="ghost" size="sm" aria-label={`Comment actions for ${commentName(comment, name)}`} />}
                >
                  <EllipsisHorizontalIcon aria-hidden="true" />
                </MenuTrigger>
                <MenuContent>
                  {mine && (
                    <MenuItem
                      onSelect={() => {
                        setText(kept || comment.body)
                        setEditing('picked')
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
                    onSelect={() =>
                      copy(new URL(`/issues/${issueKey(number).toLowerCase()}#comment-${comment.id}`, window.location.origin).href, 'link to comment')
                    }
                  >
                    <LinkIcon aria-hidden="true" />
                    Copy link to comment
                  </MenuItem>
                  <NewIssueItem description={comment.body} />
                  {withdrawable && (
                    <MenuItem onSelect={() => withdrawQuestion(number, comment.id)}>
                      <XMarkIcon aria-hidden="true" />
                      Withdraw question
                    </MenuItem>
                  )}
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
            </>
          )}
        </span>
      </div>
      {editing ? (
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault()
            save()
          }}
          className="flex flex-col gap-2"
        >
          <Textarea
            aria-label="Edit comment"
            mentions={mentionable}
            uploadImage={uploadImage}
            autoFocus={editing === 'picked'}
            value={draft}
            onValueChange={(text) => {
              setText(text)
              setDraft(key, text === comment.body ? '' : text)
            }}
            onKeyDown={(event) => {
              // Escape with the @ list open only closes the list.
              if (event.key === 'Escape' && event.currentTarget.dataset.open === undefined) {
                event.preventDefault()
                stopEditing()
              } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                save()
              }
            }}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" onClick={stopEditing}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={!ready}>
              Save
            </Button>
          </div>
        </form>
      ) : (
        <>
          {question && (
            <div className="flex items-start gap-2 text-sm text-fg-muted">
              {/* An avatar's room, so the icon and text sit under the author's picture and name. */}
              <QuestionMarkCircleIcon aria-hidden="true" className="mx-0.5 my-px size-4 shrink-0" />
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 wrap-anywhere">
                  Question for <Value>{name(question.askedOf)}</Value>
                </span>
                {question.blocking && !question.answer && !question.withdrawnAt && <Badge tone="warning">Blocking</Badge>}
              </span>
            </div>
          )}
          <Markdown highlight={comment.mentions.map((id) => `@${name(id)}`)}>{comment.body}</Markdown>
        </>
      )}
      {question && (
        <>
          <QuestionOptions
            question={question}
            issue={number}
            id={comment.id}
            asker={author}
            answered={question.answer && <Answered question={question} what="Answered by" name={name} />}
            onWriteOwn={onWriteOwn}
          />
          {(question.withdrawnAt || question.answer?.option === null) && (
            <div className="text-sm text-pretty wrap-anywhere text-fg-muted">
              {question.withdrawnAt ? (
                <Done what="Withdrawn by" who={question.withdrawnBy} at={question.withdrawnAt} name={name} />
              ) : (
                <Answered question={question} what="Answered in their own words by" name={name} />
              )}
            </div>
          )}
        </>
      )}
      <Reactions comment={comment} number={number} name={name} />
      {near && (
        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogContent size="sm" className="flex flex-col gap-4">
            <DialogTitle>Delete this comment?</DialogTitle>
            <DialogDescription>
              {replies > 0
                ? `It’s deleted for everyone with its ${replies === 1 ? 'reply' : `${replies} replies`}, and can’t be restored.`
                : 'It’s deleted for everyone and can’t be restored.'}
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button />}>Cancel</DialogClose>
              <DialogClose render={<Button variant="danger" onClick={() => deleteComment(number, comment.id)} />}>Delete comment</DialogClose>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
})

type Thread = { comment: Comment; replies: Comment[]; number: number; name: Name; ago: string }

const sameThread = (a: Thread, b: Thread) =>
  a.comment === b.comment &&
  a.replies.length === b.replies.length &&
  a.replies.every((reply, index) => reply === b.replies[index]) &&
  a.number === b.number &&
  a.name === b.name &&
  a.ago === b.ago

// A comment with its replies, one card, ending in a box to reply.
// A question's thread can switch its box to answering it in your own words.
const CommentThread = memo(function CommentThread({ comment, replies, number, name }: Thread) {
  const [answering, setAnswering] = useState(false)
  const writeOwn = useCallback(() => setAnswering(true), [])
  return (
    <li>
      <Card variant="raised" padding="none" className="-mx-3">
        <CommentEntry comment={comment} number={number} name={name} ago={agoOf(comment)} replies={replies.length} onWriteOwn={writeOwn} />
        {replies.map((reply) => (
          <Fragment key={reply.id}>
            <Separator />
            <CommentEntry comment={reply} number={number} name={name} ago={agoOf(reply)} />
          </Fragment>
        ))}
        <Separator />
        {answering ? (
          <Composer
            key="answer"
            number={number}
            parentId={comment.id}
            label="Answer"
            placeholder="Write your answer…"
            answering={() => setAnswering(false)}
          />
        ) : (
          <ReplyBox number={number} parentId={comment.id} to={commentName(comment, name)} />
        )}
      </Card>
    </li>
  )
}, sameThread)

// Where a thread's replies are typed: an empty box's room until it's near the screen, unless a reply was left in it.
function ReplyBox({ number, parentId, to }: { number: number; parentId: number; to: string }) {
  const room = useRef<HTMLDivElement>(null)
  const near = useNear(room, useDraft(draftKey(number, parentId)) !== '')
  if (!near) return <div ref={room} className="h-10" />
  return <Composer number={number} parentId={parentId} to={to} label="Reply" placeholder="Leave a reply…" />
}

const draftKey = (number: number, parentId: number | null, answering = false) => `${answering ? 'answer' : 'comment'}-${number}-${parentId}`

// A box that posts a comment, or a reply to parentId. Ctrl+Enter (⌘Enter on a Mac) posts it too. With `answering`, it
// answers the question parentId asks instead, in your own words, then calls answering to leave that mode; Cancel or
// Escape leaves it too. What's typed stays for when you come back to it, unless you Cancel. to: the comment a reply is to.
function Composer({
  number,
  parentId = null,
  to,
  label,
  placeholder,
  answering,
}: {
  number: number
  parentId?: number | null
  to?: string
  label: string
  placeholder: string
  answering?: () => void
}) {
  const mentionable = useMentionable()
  const key = draftKey(number, parentId, !!answering)
  const draft = useDraft(key)
  const [posting, setPosting] = useState(false)
  const held = posting || uploading(draft)

  const post = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!draft.trim() || held) return
    setPosting(true)
    const saved = answering ? await answerQuestion(number, parentId!, { body: draft }) : await addComment(number, draft, parentId)
    setPosting(false)
    if (!saved) return
    if (!draftSent(key, draft)) answering?.()
  }

  return (
    <form onSubmit={post} className={parentId && !answering ? 'flex items-end' : 'flex flex-col'}>
      <Textarea
        variant="plain"
        mentions={mentionable}
        uploadImage={uploadImage}
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onValueChange={(text) => setDraft(key, text)}
        autoFocus={!!answering}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            post()
          } else if (answering && event.key === 'Escape' && event.currentTarget.dataset.open === undefined) {
            event.preventDefault()
            answering()
          }
        }}
        className="flex-1"
      />
      {answering ? (
        <div className="flex justify-end gap-2 px-1.5 pb-1.5">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(key, '')
              answering()
            }}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" variant="primary" disabled={held}>
            Answer
          </Button>
        </div>
      ) : (
        <div className="flex justify-end px-1.5 pb-1.5">
          <Tooltip shortcut="Mod+Enter">
            <TooltipTrigger
              render={
                <Button
                  type="submit"
                  variant="ghost"
                  size="sm"
                  aria-label={parentId ? `Post reply to ${to}` : 'Post comment'}
                  disabled={uploading(draft)}
                />
              }
            >
              <ArrowUpIcon aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>
              {parentId ? 'Post reply' : 'Post comment'}
              <TooltipShortcut />
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </form>
  )
}

// The issue's history and conversation, oldest first, with a box to add a comment at the end.
export default function IssueActivity({ issue }: { issue: Issue }) {
  const events = useActivity(issue.number, issue.updatedAt)
  const heading = useId()
  const people = useSamePeople()
  const name = useCallback((id: string | null) => people.find((person) => person.id === id)?.name ?? 'Someone', [people])
  const loaded = events !== undefined
  const replies = repliesOf(events ?? [])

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
    <People value={people}>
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
                  replies={replies.get(block.comment.id) ?? []}
                  number={issue.number}
                  name={name}
                  ago={[block.comment, ...(replies.get(block.comment.id) ?? [])].map(agoOf).join()}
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
    </People>
  )
}
