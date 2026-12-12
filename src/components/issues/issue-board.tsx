import { PlusIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { type ReactNode, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { type Issue, type Status, isCompleted, updateIssue, usePeople, useProjects } from '@/data/issues'
import { type DisplayProperty, useView } from '@/data/view'
import { DueDate } from './due-date'
import IssueLabel from './issue-label'
import IssueMenu from './issue-menu'
import { useNewIssue } from './new-issue'
import { statusOptions, statusTints } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'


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
        {show('assignee') && assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} size="sm" className="ml-auto" />}
      </div>
      {title}
      {show('labels') && issue.labels.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {issue.labels.map((label) => (
            <IssueLabel key={label} name={label} />
          ))}
        </div>
      )}
    </>
  )
}

type Drag = { issue: Issue; from: DOMRect; dx: number; dy: number; over?: Status }

type IssueBoardProps = {
  issues: Issue[]
  picked: number[]
  // What a selected card's menu and drag change: every selected issue.
  selection: Issue[]
  children?: ReactNode
}

// One column per status. Dragging a card with a mouse or pen to another column sets its status; touch, keyboard and
// screen-reader users do it from the card's menu (long press, right-click or Shift+F10), whose Status items the list
// rows share.
export default function IssueBoard({ issues, picked, selection, children }: IssueBoardProps) {
  const view = useView()
  const newIssue = useNewIssue()
  const board = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // Set when a drag ends, so the click that follows the pointer's release doesn't open the issue.
  const justDragged = useRef(false)
  const columns = statusOptions.filter((option) => view.completed !== 'none' || !isCompleted({ status: option.value }))

  // shortcut: scrolls only while the pointer moves; a timer would keep it going while the pointer rests at the edge.
  const scrollNearEdge = (x: number) => {
    const scroller = board.current
    if (!scroller) return
    const box = scroller.getBoundingClientRect()
    if (x < box.left + 48) scroller.scrollLeft -= 16
    else if (x > box.right - 48) scroller.scrollLeft += 16
  }

  // Follows the pointer on window, so a fast move or a release outside the card still counts. A press that moves
  // under 4px stays a click on the card's link.
  const startDrag = (x: number, y: number, from: DOMRect, issue: Issue, moving: Issue[]) => {
    let current: Drag | null = null
    const move = (event: PointerEvent) => {
      const dx = event.clientX - x
      const dy = event.clientY - y
      if (!current && Math.hypot(dx, dy) < 4) return
      scrollNearEdge(event.clientX)
      const column = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-column]')
      current = { issue, from, dx, dy, over: column?.dataset.column as Status | undefined }
      setDrag(current)
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('keydown', escape, true)
      if (!current) return
      justDragged.current = true
      setDrag(null)
    }
    const end = (event: PointerEvent) => {
      stop()
      const status = current?.over
      if (event.type === 'pointerup' && status && status !== issue.status) moving.forEach((one) => updateIssue(one.number, { status }))
    }
    // Escape drops the card back where it was, and nothing else hears it.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !current) return
      event.stopPropagation()
      stop()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('keydown', escape, true)
  }

  const card = (issue: Issue) => {
    const selected = picked.includes(issue.number)
    const moving = selected ? selection : [issue]
    return (
      <IssueMenu
        key={issue.number}
        issue={issue}
        issues={moving}
        selected={selected}
        data-dragging={drag?.issue.number === issue.number || undefined}
        className={cn(
          cardLook,
          'shrink-0 transition-[background-color,opacity] duration-100 ease-out select-none hover:bg-control-hover data-dragging:opacity-40 data-open:bg-control-hover data-selected:bg-selected',
        )}
        onPointerDown={(event) => {
          justDragged.current = false
          // Touch scrolls the board, and a long press opens the menu instead.
          if (event.pointerType === 'touch' || event.button !== 0) return
          startDrag(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect(), issue, moving)
        }}
        onClickCapture={(event) => {
          if (!justDragged.current) return
          event.preventDefault()
          event.stopPropagation()
        }}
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
                'line-clamp-3 text-pretty after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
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
      {/* Below sm each column takes most of the width and snaps into place, so the next one peeks in from the side. */}
      <div ref={board} className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-2 max-sm:snap-x max-sm:snap-mandatory">
        {columns.map(({ value: status, label }) => {
          const cards = issues.filter((issue) => issue.status === status)
          const tint = statusTints[status]
          return (
            <section
              key={status}
              data-column={status}
              data-over={(drag?.over === status && drag.issue.status !== status) || undefined}
              aria-labelledby={`column-${status}`}
              className="flex max-w-96 min-w-64 flex-1 basis-0 snap-start flex-col gap-1 rounded-lg transition-colors duration-100 ease-out data-over:bg-accent-subtle max-sm:flex-none max-sm:basis-4/5"
            >
              <div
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
            style={{ left: drag.from.left + drag.dx, top: drag.from.top + drag.dy, width: drag.from.width }}
            className={cn(cardLook, 'pointer-events-none fixed z-50 shadow-lg motion-safe:rotate-2')}
          >
            <CardBody issue={drag.issue} properties={view.properties} title={<span className="line-clamp-3 text-pretty text-fg">{drag.issue.title}</span>} />
          </div>,
          document.body,
        )}
    </div>
  )
}
