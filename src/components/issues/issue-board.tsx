import { PlusIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import type { ComponentProps, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { preloadIssue } from '@/data/activity'
import { type Issue, type Status, isCompleted, updateIssue, usePeople, useProjects } from '@/data/issues'
import { type DisplayProperty, useView } from '@/data/view'
import BlockingChips from './blocking-chips'
import { WaitingOnChip } from './waiting-on'
import { DueDate } from './due-date'
import IssueLabel from './issue-label'
import IssueMenu from './issue-menu'
import { useJustDone } from './just-done'
import { dropSide, moveActions, savePlaces } from './list-drag'
import { type DropSide, dropInto } from './manual-order'
import { useNewIssue } from './new-issue'
import { priorityLabels, statusOptions, statusTints } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'
import VirtualItems from './virtual-items'
import { usePointerDrag } from './use-pointer-drag'

const cardLook = 'relative flex flex-col gap-1.5 rounded-lg bg-raised p-2.5 text-base shadow-md'

// The title's line is a list row's: drawn by issue-done.css once done, a plain one when canceled.
const titleLook = (issue: Issue) =>
  cn(
    'line-clamp-3 text-pretty wrap-break-word',
    isCompleted(issue) ? 'text-fg-muted' : 'text-fg',
    issue.status === 'canceled' && 'line-through decoration-fg-subtle',
  )

function CardTitle({ issue }: { issue: Issue }) {
  return (
    <span data-done={issue.status === 'done' || undefined} className="issue-row-title">
      {issue.title}
    </span>
  )
}

// What a card shows, shared by the card and the copy that follows the pointer while it's dragged.
function CardBody({ issue, properties, title }: { issue: Issue; properties: DisplayProperty[]; title: ReactNode }) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  const project = useProjects().find((one) => one.id === issue.projectId)
  const show = (property: DisplayProperty) => properties.includes(property)
  return (
    <>
      <div className="flex h-5 items-center gap-2">
        {show('priority') && (
          <>
            <PriorityIcon priority={issue.priority} />
            <span className="sr-only">{priorityLabels[issue.priority]}</span>
          </>
        )}
        {show('id') && <span className="text-sm text-fg-muted tabular-nums">{issue.key}</span>}
        {show('project') && <span className="min-w-0 truncate text-sm text-fg-muted">{project?.name}</span>}
        {show('due') && <DueDate issue={issue} />}
        {show('assignee') && assignee && (
          <Avatar name={assignee.name} src={assignee.avatarUrl} agent={assignee.agent} size="sm" className="ml-auto" />
        )}
      </div>
      {title}
      {/* Hidden while it holds nothing: no open question, no blockers and no labels shown. */}
      <div className="flex flex-wrap gap-1.5 empty:hidden">
        <WaitingOnChip issue={issue.number} />
        <BlockingChips issue={issue} />
        {show('labels') && issue.labels.map((label) => <IssueLabel key={label} name={label} />)}
      </div>
    </>
  )
}

// A card in its column. Set done, it plays a list row's done moment (issue-done.css) in the Done column.
function Card({ issue, properties, className, ...menu }: { properties: DisplayProperty[] } & Omit<ComponentProps<typeof IssueMenu>, 'children'>) {
  const justDone = useJustDone(issue)
  return (
    <IssueMenu issue={issue} data-just-done={justDone || undefined} className={cn('issue-row', cardLook, className)} {...menu}>
      <CardBody
        issue={issue}
        properties={properties}
        title={
          <Link
            to="/issues/$key"
            params={{ key: issue.key }}
            onPointerEnter={() => preloadIssue(issue.number)}
            onFocus={() => preloadIssue(issue.number)}
            draggable={false}
            className={cn(
              titleLook(issue),
              'after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
            )}
          >
            <CardTitle issue={issue} />
          </Link>
        }
      />
    </IssueMenu>
  )
}

type IssueBoardProps = {
  issues: Issue[]
  picked: number[]
  // What a selected card's menu and drag change: every selected issue.
  selection: Issue[]
  children?: ReactNode
}

type Dragged = { issue: Issue; moving: Issue[] }
type Over = { column: Status; card?: number; side: DropSide }

// One column per status. Dragging a card to another column sets its status (`usePointerDrag`; a finger holds it first),
// and in Manual ordering it lands in the gap the pointer is nearest, in its own column or another. A selected card moves
// the whole selection, in its order. Keyboard and screen-reader users do the same from the card's menu (long press,
// right-click or Shift+F10): its Status items, shared with the list rows, and Move up and Move down.
export default function IssueBoard({ issues, picked, selection, children }: IssueBoardProps) {
  const view = useView()
  const newIssue = useNewIssue()
  const columns = statusOptions.filter((option) => view.completed !== 'none' || !isCompleted({ status: option.value }))

  const manual = view.ordering === 'manual'
  const { drag, handlers, follow } = usePointerDrag<Dragged, Over>((under, _, y) => {
    const column = under?.closest<HTMLElement>('[data-column]')?.dataset.column as Status | undefined
    if (!column) return undefined
    // Only Manual ordering cares which card; elsewhere the column alone is the target.
    const card = manual ? under?.closest<HTMLElement>('[data-issue]') : undefined
    return { column, card: card ? Number(card.dataset.issue) : undefined, side: dropSide(under, card, y, view.ordering) }
  })

  // What a drop does: the column it changes the cards to (none when they're already there), the line showing where they
  // land, and the change.
  const plan = ({ moving }: Dragged, over: Over | undefined) => {
    if (!over) return undefined
    const status = over.column
    const cards = issues.filter((one) => one.status === status)
    if (!manual) {
      const coming = moving.filter((one) => one.status !== status)
      return coming.length === 0 ? undefined : { column: status, apply: () => coming.forEach((one) => updateIssue(one.number, { status })) }
    }
    const drop = dropInto(cards, moving, over.card, over.side)
    if (!drop) return undefined
    return {
      column: moving.every((one) => one.status === status) ? undefined : status,
      line: drop.line,
      apply: () => savePlaces(drop.changes, cards, { status }),
    }
  }
  const current = drag && plan(drag.item, drag.over)

  const card = (issue: Issue, cards: Issue[]) => {
    const selected = picked.includes(issue.number)
    const moving = selected ? selection : [issue]
    return (
      <Card
        issue={issue}
        properties={view.properties}
        issues={moving}
        selected={selected}
        move={moveActions(cards, moving, view.ordering)}
        data-dragging={drag?.item.moving.some((one) => one.number === issue.number) || undefined}
        // A line in the gap above or below this card: where a drop now would put the dragged card.
        data-drop-line={current?.line?.row === issue.number ? current.line.side : undefined}
        className={cn(
          'transition-[background-color,opacity] duration-100 ease-out select-none hover:bg-control-hover data-dragging:opacity-40 data-open:bg-control-hover data-selected:bg-selected',
          'before:pointer-events-none before:absolute before:inset-x-1 before:hidden before:h-0.5 before:rounded-full before:bg-accent data-[drop-line=after]:before:-bottom-1.25 data-[drop-line=after]:before:block data-[drop-line=before]:before:-top-1.25 data-[drop-line=before]:before:block',
        )}
        {...handlers({ issue, moving }, (over) => plan({ issue, moving }, over)?.apply())}
      />
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* Below sm each column takes most of the width and snaps into place, so the next one peeks in from the side; not
          during a drag, where snapping would undo each step of the edge scrolling. */}
      <div className={cn('flex min-h-0 flex-1 gap-3 overflow-x-auto p-2', !drag && 'max-sm:snap-x max-sm:snap-mandatory')}>
        {columns.map(({ value: status, label }) => {
          const cards = issues.filter((issue) => issue.status === status)
          const tint = statusTints[status]
          return (
            <section
              key={status}
              data-column={status}
              data-over={current?.column === status || undefined}
              aria-labelledby={`column-${status}`}
              className="flex max-w-96 min-w-64 flex-1 basis-0 snap-start flex-col gap-1 rounded-lg transition-colors duration-100 ease-out data-over:bg-accent-subtle max-sm:flex-none max-sm:basis-4/5"
            >
              <div
                // A card dropped on the band goes to the top of the column, in Manual ordering.
                data-band
                // Padded to the cards' content, so its icon and + sit over each card's first icon and avatar.
                className={cn(
                  'flex h-9 shrink-0 items-center gap-2 rounded-md bg-sunken pr-3 pl-3.5 text-sm font-medium text-fg select-none',
                  tint && 'bg-linear-to-r to-60%',
                  tint,
                )}
              >
                <h2 id={`column-${status}`} className="flex min-w-0 flex-1 items-center gap-2">
                  <StatusIcon status={status} />
                  {label}
                  <span className="font-normal text-fg-muted tabular-nums">{cards.length}</span>
                </h2>
                <Button variant="ghost" size="sm" aria-label={`New issue in ${label}`} onClick={() => newIssue({ status })}>
                  <PlusIcon aria-hidden="true" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-1 pt-1 pb-2">
                <VirtualItems items={cards.map((issue) => ({ issue }))} draw={({ issue }) => card(issue, cards)} height={5} gap={0.5} measured />
              </div>
            </section>
          )
        })}
      </div>
      {children}
      {drag &&
        createPortal(
          <div
            aria-hidden="true"
            ref={follow}
            style={{ left: drag.from.left, top: drag.from.top, width: drag.from.width }}
            className={cn(cardLook, 'pointer-events-none fixed z-50 shadow-lg motion-safe:rotate-2')}
          >
            <CardBody
              issue={drag.item.issue}
              properties={view.properties}
              title={
                <span className={titleLook(drag.item.issue)}>
                  <CardTitle issue={drag.item.issue} />
                </span>
              }
            />
          </div>,
          document.body,
        )}
    </div>
  )
}
