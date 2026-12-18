import { PlusIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useRef } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { type Issue, type Status, isCompleted, updateIssue, usePeople, useProjects } from '@/data/issues'
import { type DisplayProperty, useView } from '@/data/view'
import BlockingChips from './blocking-chips'
import { DueDate } from './due-date'
import IssueLabel from './issue-label'
import IssueMenu from './issue-menu'
import { moveActions, savePlaces } from './list-drag'
import { type Side, dropInto } from './manual-order'
import { useNewIssue } from './new-issue'
import { statusOptions, statusTints } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'
import { usePointerDrag } from './use-pointer-drag'

const cardLook = 'relative flex flex-col gap-1.5 rounded-lg bg-raised p-2.5 text-base shadow-md'

// What a card shows, shared by the card and the copy that follows the pointer while it's dragged.
function CardBody({ issue, properties, title }: { issue: Issue; properties: DisplayProperty[]; title: ReactNode }) {
  const assignee = usePeople().find((person) => person.id === issue.assigneeId)
  const project = useProjects().find((one) => one.id === issue.projectId)
  const show = (property: DisplayProperty) => properties.includes(property)
  return (
    <>
      <div className="flex h-5 items-center gap-2">
        {show('priority') && <PriorityIcon priority={issue.priority} />}
        {show('id') && <span className="text-sm text-fg-muted tabular-nums">{issue.key}</span>}
        {show('project') && <span className="min-w-0 truncate text-sm text-fg-muted">{project?.name}</span>}
        {show('due') && <DueDate issue={issue} />}
        {show('assignee') && assignee && (
          <Avatar name={assignee.name} src={assignee.avatarUrl} agent={assignee.agent} size="sm" className="ml-auto" />
        )}
      </div>
      {title}
      {/* Hidden while it holds nothing: no blockers and no labels shown. */}
      <div className="flex flex-wrap gap-1.5 empty:hidden">
        <BlockingChips issue={issue} />
        {show('labels') && issue.labels.map((label) => <IssueLabel key={label} name={label} />)}
      </div>
    </>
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
// side: which half of the card the pointer is on, or, off the cards, 'top' over the column's band and 'end' below.
type Over = { column: Status; card?: number; side: Side | 'top' | 'end' }

// One column per status. Dragging a card to another column sets its status (`usePointerDrag`; a finger holds it first),
// and in Manual ordering it lands in the gap the pointer is nearest, in its own column or another. A selected card moves
// the whole selection, in its order. Keyboard and screen-reader users do the same from the card's menu (long press,
// right-click or Shift+F10): its Status items, shared with the list rows, and Move up and Move down.
export default function IssueBoard({ issues, picked, selection, children }: IssueBoardProps) {
  const view = useView()
  const newIssue = useNewIssue()
  const board = useRef<HTMLDivElement>(null)
  const columns = statusOptions.filter((option) => view.completed !== 'none' || !isCompleted({ status: option.value }))

  // shortcut: scrolls only while the pointer moves; a timer would keep it going while the pointer rests at the edge.
  const scrollNearEdge = (x: number) => {
    const scroller = board.current
    if (!scroller) return
    const box = scroller.getBoundingClientRect()
    if (x < box.left + 48) scroller.scrollLeft -= 16
    else if (x > box.right - 48) scroller.scrollLeft += 16
  }

  const manual = view.ordering === 'manual'
  const { drag, handlers, follow } = usePointerDrag<Dragged, Over>((under, _, y) => {
    const column = under?.closest<HTMLElement>('[data-column]')?.dataset.column as Status | undefined
    if (!column) return undefined
    // Only Manual ordering cares which card and which half; elsewhere the column alone is the target.
    if (!manual) return { column, side: 'end' }
    const card = under?.closest<HTMLElement>('[data-issue]')
    const box = card?.getBoundingClientRect()
    const side = box ? (y < box.top + box.height / 2 ? 'before' : 'after') : under?.closest('[data-band]') ? 'top' : 'end'
    return { column, card: card ? Number(card.dataset.issue) : undefined, side }
  }, scrollNearEdge)

  // What a drop does: the column it changes the cards to (none when they're already there), the line showing where they
  // land, and the change.
  const plan = ({ issue, moving }: Dragged, over: Over | undefined) => {
    if (!over) return undefined
    const status = over.column
    const cards = issues.filter((one) => one.status === status)
    if (!manual) {
      return status === issue.status ? undefined : { column: status, apply: () => moving.forEach((one) => updateIssue(one.number, { status })) }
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

  const card = (issue: Issue, _: number, cards: Issue[]) => {
    const selected = picked.includes(issue.number)
    const moving = selected ? selection : [issue]
    return (
      <IssueMenu
        key={issue.number}
        issue={issue}
        issues={moving}
        selected={selected}
        move={moveActions(cards, moving, view.ordering)}
        data-dragging={drag?.item.moving.some((one) => one.number === issue.number) || undefined}
        // A line in the gap above or below this card: where a drop now would put the dragged card.
        data-drop-line={current?.line?.row === issue.number ? current.line.side : undefined}
        className={cn(
          cardLook,
          'shrink-0 transition-[background-color,opacity] duration-100 ease-out select-none hover:bg-control-hover data-dragging:opacity-40 data-open:bg-control-hover data-selected:bg-selected',
          'before:pointer-events-none before:absolute before:inset-x-1 before:hidden before:h-0.5 before:rounded-full before:bg-accent data-[drop-line=after]:before:-bottom-1.25 data-[drop-line=after]:before:block data-[drop-line=before]:before:-top-1.25 data-[drop-line=before]:before:block',
        )}
        {...handlers({ issue, moving }, (over) => plan({ issue, moving }, over)?.apply())}
      >
        <CardBody
          issue={issue}
          properties={view.properties}
          title={
            <Link
              to="/issues/$key"
              params={{ key: issue.key }}
              draggable={false}
              className={cn(
                'line-clamp-3 text-pretty wrap-break-word after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
                issue.status === 'canceled' ? 'text-fg-muted line-through decoration-fg-subtle' : 'text-fg',
              )}
            >
              {issue.title}
            </Link>
          }
        />
      </IssueMenu>
    )
  }

  return (
    <div className="flex h-full flex-col">
      {/* Below sm each column takes most of the width and snaps into place, so the next one peeks in from the side; not
          during a drag, where snapping would undo each step of scrollNearEdge. */}
      <div ref={board} className={cn('flex min-h-0 flex-1 gap-3 overflow-x-auto p-2', !drag && 'max-sm:snap-x max-sm:snap-mandatory')}>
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
                className={cn(
                  'flex h-9 shrink-0 items-center gap-2 rounded-md bg-sunken pr-1.5 pl-2 text-sm font-medium text-fg select-none',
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
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pt-1 pb-2">{cards.map(card)}</div>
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
              title={<span className="line-clamp-3 text-pretty wrap-break-word text-fg">{drag.item.issue.title}</span>}
            />
          </div>,
          document.body,
        )}
    </div>
  )
}
