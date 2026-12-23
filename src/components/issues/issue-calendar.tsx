import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { type ReactElement, type ReactNode, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import { today } from '@/design-system/day'
import { preloadIssue } from '@/data/activity'
import { type Issue, isCompleted, updateIssue } from '@/data/issues'
import { fullDayLabel, monthDays, monthLabel, stepMonth, thisMonth, toRedate } from './calendar'
import { DueDatePicker } from './due-date'
import IssueMenu from './issue-menu'
import { dueState } from './list-view'
import { useNewIssue } from './new-issue'
import { statusLabels } from './options'
import StatusIcon from './status-icon'
import { usePointerDrag } from './use-pointer-drag'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// How many issues a day shows before the rest fold into "+N more".
const FOLD = 3

const chipLook = 'relative flex h-6 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-sm max-sm:px-1 max-sm:text-xs'

// The month last shown, so coming back from an issue finds it again; null is the current one, whatever day it gets to be.
let lastMonth: string | null = null

const titleLook = (issue: Issue) =>
  cn(
    dueState(issue) === 'overdue' ? 'text-fg-danger' : isCompleted(issue) ? 'text-fg-muted' : 'text-fg',
    isCompleted(issue) && 'line-through decoration-fg-subtle',
  )

function IssueTitle({ issue, className }: { issue: Issue; className: string }) {
  return (
    <Link
      to="/issues/$key"
      params={{ key: issue.key }}
      onPointerEnter={() => preloadIssue(issue.number)}
      onFocus={() => preloadIssue(issue.number)}
      draggable={false}
      className={cn(
        'min-w-0 flex-1 after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
        titleLook(issue),
        className,
      )}
    >
      {issue.title}
      <span className="sr-only">, {statusLabels[issue.status]}</span>
      {dueState(issue) === 'overdue' && <span className="sr-only">, overdue</span>}
    </Link>
  )
}

type Dragged = { issue: Issue; moving: Issue[] }

type IssueCalendarProps = {
  // The issues with a due date, in the order a day lists them.
  issues: Issue[]
  // How many of the page's issues have no due date, so aren't on any day.
  undated: number
  picked: number[]
  // What a selected issue's menu and drag change: every selected issue.
  selection: Issue[]
  children?: ReactNode
}

// A month of due dates, a cell per day. Dragging an issue to another day makes it due then (`usePointerDrag`; a finger
// holds it first), and a selected one moves the whole selection. Without dragging: the issue's menu (right-click, long
// press or Shift+F10) has the near days, and a day's list, opened from its number or "+N more", a date field per issue.
export default function IssueCalendar({ issues, undated, picked, selection, children }: IssueCalendarProps) {
  const newIssue = useNewIssue()
  const [shown, setShown] = useState(lastMonth)
  const show = (month: string | null) => {
    lastMonth = month
    setShown(month)
  }
  const now = today()
  const month = shown ?? thisMonth()

  const { drag, handlers, follow } = usePointerDrag<Dragged, string>((under) => under?.closest<HTMLElement>('[data-day]')?.dataset.day)
  const target = drag?.over && toRedate(drag.item.moving, drag.over).length > 0 ? drag.over : undefined

  // An issue on a day or in its list; `dropped` runs after a drop on any day.
  const item = (issue: Issue, className: string, body: ReactNode, dropped?: () => void) => {
    const selected = picked.includes(issue.number)
    const moving = selected ? selection : [issue]
    return (
      <IssueMenu
        key={issue.number}
        issue={issue}
        issues={moving}
        selected={selected}
        data-dragging={drag?.item.moving.some((one) => one.number === issue.number) || undefined}
        className={cn(
          'transition-[background-color,opacity] duration-100 ease-out select-none hover:bg-selected data-dragging:opacity-40 data-open:bg-selected data-selected:bg-accent-subtle',
          className,
        )}
        {...handlers({ issue, moving }, (day) => {
          toRedate(moving, day).forEach((one) => updateIssue(one.number, { dueDate: day }))
          dropped?.()
        })}
      >
        {body}
      </IssueMenu>
    )
  }

  const chip = (issue: Issue) =>
    item(
      issue,
      // On a day outside the month, bg-sunken over the gray took an overdue title's red under 4.5:1.
      cn(chipLook, issue.dueDate?.startsWith(month) ? 'bg-sunken' : 'bg-panel'),
      <>
        {/* A phone's day is as narrow as the icon and a letter or two: the title takes it all. */}
        <span className="flex max-sm:hidden">
          <StatusIcon status={issue.status} />
        </span>
        <IssueTitle issue={issue} className="truncate max-sm:text-clip" />
      </>,
    )

  const listed = (issue: Issue, close: () => void) =>
    item(
      issue,
      'relative flex items-center gap-2 rounded-md py-0.5 pl-2 text-base',
      <>
        <StatusIcon status={issue.status} />
        <IssueTitle issue={issue} className="line-clamp-2 wrap-break-word" />
        <span className="relative z-10 flex">
          <DueDatePicker
            variant="ghost"
            value={issue.dueDate}
            state={dueState(issue)}
            onChange={(dueDate) => updateIssue(issue.number, { dueDate })}
          />
        </span>
      </>,
      close,
    )

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 border-b border-edge bg-panel">
        <div className="flex h-11 items-center gap-2 px-4">
          <h2 aria-live="polite" className="shrink-0 text-base font-medium text-fg">
            {monthLabel(month)}
          </h2>
          {undated > 0 && <span className="min-w-0 truncate text-sm text-fg-muted tabular-nums">{undated} undated</span>}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" aria-label="Previous month" onClick={() => show(stepMonth(month, -1))}>
              <ChevronLeftIcon aria-hidden="true" />
            </Button>
            <Button size="sm" onClick={() => show(null)}>
              Today
            </Button>
            <Button variant="ghost" size="sm" aria-label="Next month" onClick={() => show(stepMonth(month, 1))}>
              <ChevronRightIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div aria-hidden="true" className="grid grid-cols-7 pb-1 text-sm text-fg-muted">
          {weekdays.map((name) => (
            <span key={name} className="px-2.5 max-sm:px-0 max-sm:text-center">
              {name}
            </span>
          ))}
        </div>
      </div>
      <ol className="grid flex-1 auto-rows-fr grid-cols-7">
        {monthDays(month).map((day) => {
          const due = issues.filter((issue) => issue.dueDate === day)
          const number = Number(day.slice(8))
          const label = fullDayLabel(day)
          const list = (trigger: ReactElement, name: ReactNode) => (
            <DayList label={label} trigger={trigger} name={name} dragging={drag !== null}>
              {(close) => due.map((issue) => listed(issue, close))}
            </DayList>
          )
          return (
            <li
              key={day}
              data-day={day}
              data-over={target === day || undefined}
              className={cn(
                'group/day flex min-h-32 min-w-0 flex-col gap-0.5 border-r border-b border-edge p-1 transition-colors duration-100 ease-out nth-[7n]:border-r-0 max-sm:p-0.5',
                !day.startsWith(month) && 'bg-canvas',
                'data-over:bg-accent-subtle',
              )}
            >
              <div className="flex h-6 shrink-0 items-center justify-between">
                {due.length > 0 ? (
                  list(
                    <Button variant={day === now ? 'primary' : 'ghost'} size="xs" className="max-sm:w-5" />,
                    <>
                      <span aria-hidden="true" className="tabular-nums">
                        {number}
                      </span>
                      <span className="sr-only">
                        {label}
                        {day === now && ', today'}, {due.length} due
                      </span>
                    </>,
                  )
                ) : (
                  <time
                    dateTime={day}
                    aria-current={day === now ? 'date' : undefined}
                    className={cn(
                      'flex h-5 items-center rounded-md px-1.5 text-sm font-medium tabular-nums max-sm:w-5 max-sm:justify-center max-sm:px-0',
                      day === now ? 'bg-accent text-fg-on-accent' : 'text-fg-muted',
                    )}
                  >
                    {number}
                  </time>
                )}
                <span className="flex opacity-0 transition-opacity duration-100 ease-out group-hover/day:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                  <Button variant="ghost" size="xs" aria-label={`New issue due ${label}`} onClick={() => newIssue({ dueDate: day })}>
                    <PlusIcon aria-hidden="true" />
                  </Button>
                </span>
              </div>
              {due.slice(0, FOLD).map(chip)}
              {due.length > FOLD &&
                list(
                  <Button variant="ghost" size="xs" className="w-full justify-start" />,
                  <span className="tabular-nums">
                    +{due.length - FOLD}
                    <span className="max-sm:sr-only"> more</span>
                  </span>,
                )}
            </li>
          )
        })}
      </ol>
      {children}
      {drag &&
        createPortal(
          <div
            aria-hidden="true"
            ref={follow}
            style={{ left: drag.from.left, top: drag.from.top, width: drag.from.width }}
            className={cn(chipLook, 'pointer-events-none fixed z-50 bg-raised shadow-lg motion-safe:rotate-2')}
          >
            <span className="flex max-sm:hidden">
              <StatusIcon status={drag.item.issue.status} />
            </span>
            <span className="min-w-0 flex-1 truncate text-fg">{drag.item.issue.title}</span>
            {drag.item.moving.length > 1 && <span className="text-fg-muted tabular-nums">+{drag.item.moving.length - 1}</span>}
          </div>,
          document.body,
        )}
    </div>
  )
}

// Every issue due on a day, with its whole title. It gets out of the way while something is dragged.
function DayList({
  label,
  trigger,
  name,
  dragging,
  children,
}: {
  label: string
  trigger: ReactElement
  name: ReactNode
  dragging: boolean
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger render={trigger}>{name}</PopoverTrigger>
      <PopoverContent align="start" withdrawn={dragging} className="flex w-80 flex-col gap-2">
        <PopoverTitle>{label}</PopoverTitle>
        <div className="-mx-2 flex max-h-80 flex-col gap-0.5 overflow-y-auto overscroll-contain">{children(() => setOpen(false))}</div>
      </PopoverContent>
    </Popover>
  )
}
