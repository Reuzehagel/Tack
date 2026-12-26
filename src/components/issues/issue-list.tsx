import { FolderIcon, PlusIcon } from '@heroicons/react/16/solid'
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import { type Issue, type Person, type Project, isCompleted, statusOrder, useIssues, useIssuesStatus, usePeople, useProjects } from '@/data/issues'
import { type ViewOptions, rememberListOrder, clearFilters, filterCount, toggleIn, useSetView, useView } from '@/data/view'
import { useShortcut } from '@/design-system/shortcuts'
import { byDueDate } from './calendar'
import IssueBoard from './issue-board'
import IssueCalendar from './issue-calendar'
import IssueRow from './issue-row'
import { byColumn, groupedProjects, nest, ordered, priorityOrder, visible } from './list-view'
import { type DropGroup, useListDrag } from './list-drag'
import { useNewIssue } from './new-issue'
import { UNASSIGNED, personOption, priorityOption, projectOption, statusOption, statusTints, unassignedOption } from './options'
import SelectionBar from './selection-bar'
import VirtualItems from './virtual-items'
import { type Threaded, subIssueCounts, threaded } from './threaded'
import EmptyState from '@/design-system/components/empty-state'
import { focusPage } from '@/design-system/page-focus'
import { rowAtHand, useSelectionAtHand } from './issue-keys'
import { focusFilterButton } from './keep-focus'

type Group = DropGroup & { icon: ReactNode; tint?: string }
type GroupedField = 'status' | 'priority' | 'assigneeId' | 'projectId'

function groups(issues: Issue[], grouping: ViewOptions['grouping'], people: Person[], projects: Project[]): Group[] {
  // The ids are saved in the view, as the groups that are collapsed.
  const by = <F extends GroupedField>(field: F, options: { value: Issue[F]; label: string; icon: ReactNode; tint?: string }[]): Group[] =>
    options.map(({ value, ...option }) => ({
      ...option,
      id: `${grouping}:${value ?? UNASSIGNED}`,
      issues: issues.filter((issue) => issue[field] === value),
      defaults: { [field]: value },
    }))
  if (grouping === 'status')
    return by(
      'status',
      statusOrder.map((status) => ({ ...statusOption(status), tint: statusTints[status] })),
    )
  if (grouping === 'priority') return by('priority', priorityOrder.map(priorityOption))
  if (grouping === 'assignee') return by('assigneeId', [...people.map(personOption), { ...unassignedOption, value: null }])
  if (grouping === 'project')
    return by(
      'projectId',
      groupedProjects(projects, issues).map((project) => ({
        ...projectOption(project),
        // A group's band doesn't size or color its icon, as a picker does.
        icon: <FolderIcon aria-hidden="true" className="size-4 text-fg-muted" />,
      })),
    )
  return []
}

const inOrder = (issues: Issue[]) => threaded(issues).map((row) => row.issue)
// The width of the widest key on the list, so every title starts in one column: capitals are wider than digits, and M and
// W wider still.
function keyWidth(issues: Issue[]) {
  let [letters, digits] = [0, 0]
  for (const { key } of issues) {
    const [project, number] = key.split('-') as [string, string]
    letters = Math.max(letters, project.length * 1.25 + (project.match(/[MW]/g)?.length ?? 0) * 0.4)
    digits = Math.max(digits, number.length)
  }
  return `max(3.5rem, ${(letters + 0.7 + digits).toFixed(2)}ch)`
}
// A row's height and the gap below it, in rem: h-10 in issue-row.tsx, whose tree lines run on over the gap.
const ROW = 2.5
const GAP = 0.125
const onChevron = (target: EventTarget | null) => target instanceof Element && target.closest('[data-slot=collapsible-chevron]') !== null

export default function IssueList({ issues, emptyText }: { issues: Issue[]; emptyText: ReactNode }) {
  const view = useView()
  const setView = useSetView()
  const toggleGroup = (id: string) => setView((current) => ({ ...current, collapsed: toggleIn(current.collapsed, id) }))
  const newIssue = useNewIssue()
  const status = useIssuesStatus()
  const people = usePeople()
  const projects = useProjects()
  const counts = subIssueCounts(useIssues())
  const matching = ordered(visible(issues, view), view.ordering)
  const board = view.layout === 'board'
  const calendar = view.layout === 'calendar'
  // The calendar holds only issues with a due date, so a selection made in the list can't move ones it doesn't show.
  const shown = calendar ? byDueDate(matching.filter((issue) => issue.dueDate !== null)) : matching
  // How many issues only the Past week setting keeps out of what's shown.
  const older =
    view.completed === 'week'
      ? visible(issues, { ...view, completed: 'all' }).filter((issue) => !calendar || issue.dueDate !== null).length - shown.length
      : 0
  // The board's columns and the calendar's days are their grouping, and none folds.
  const flat = board || calendar || view.grouping === 'none'
  const nested = view.subGrouping !== 'none' && view.subGrouping !== view.grouping
  // An empty group shows only when asked for, and never a done or canceled one while completed issues are hidden.
  const keep = (group: Group) =>
    group.issues.length > 0 ||
    (view.showEmptyGroups && !(view.completed === 'none' && group.defaults.status && isCompleted({ status: group.defaults.status })))
  const grouped = (
    flat ? [] : nest(groups(shown, view.grouping, people, projects), (inner) => (nested ? groups(inner, view.subGrouping, people, projects) : []))
  )
    .filter(keep)
    .map((group) => ({ ...group, subgroups: group.subgroups.filter(keep) }))
  const rowsOf = (group: (typeof grouped)[number], open: (id: string) => boolean = () => true) =>
    nested ? group.subgroups.filter((sub) => open(sub.id)).flatMap((sub) => inOrder(sub.issues)) : inOrder(group.issues)
  const order = (board ? byColumn(shown) : calendar ? shown : flat ? inOrder(shown) : grouped.flatMap((group) => rowsOf(group))).map(
    (issue) => issue.number,
  )
  const orderKey = order.join(',')
  useEffect(() => rememberListOrder(orderKey ? orderKey.split(',').map(Number) : []), [orderKey])

  // Selected issue numbers. Ones the list no longer shows stay out of it, without being forgotten.
  const [picked, setPicked] = useState<number[]>([])
  const anchor = useRef<number | null>(null)
  const isPicked = new Set(picked)
  const selection = shown.filter((issue) => isPicked.has(issue.number))
  // A Shift range runs over the rows on screen: collapsed groups are skipped.
  const onScreen = flat
    ? order
    : grouped
        .filter((group) => !view.collapsed.includes(group.id))
        .flatMap((group) => rowsOf(group, (id) => !view.collapsed.includes(id)).map((issue) => issue.number))

  const select = (number: number, range: boolean) => {
    const from = anchor.current === null ? -1 : onScreen.indexOf(anchor.current)
    const to = onScreen.indexOf(number)
    if (range && from !== -1 && to !== -1) {
      const span = onScreen.slice(Math.min(from, to), Math.max(from, to) + 1)
      setPicked((current) => [...new Set([...current, ...span])])
    } else {
      setPicked((current) => (current.includes(number) ? current.filter((n) => n !== number) : [...current, number]))
    }
    anchor.current = number
  }
  useShortcut('x', () => {
    const row = rowAtHand()
    if (row) select(Number(row.dataset.issue), false)
  })
  useSelectionAtHand(selection.map((issue) => issue.number))
  // Moves focus to the next row or card, or the first one on screen when none is at hand; returns its issue.
  const step = (offset: 1 | -1) => {
    const all = [...document.querySelectorAll<HTMLElement>('main [data-issue]')]
    const row = rowAtHand()
    const top = row ? 0 : (document.querySelector('main [data-issue]')?.closest('.overflow-y-auto')?.getBoundingClientRect().top ?? 0)
    const next = row ? all[all.indexOf(row) + offset] : all.find((one) => one.getBoundingClientRect().top >= top)
    next?.querySelector('a')?.focus({ preventScroll: true })
    next?.scrollIntoView({ block: 'nearest' })
    return next && Number(next.dataset.issue)
  }
  const extend = (offset: 1 | -1) => {
    const from = Number(rowAtHand()?.dataset.issue)
    if (from && !picked.includes(from)) select(from, false)
    const to = step(offset)
    if (to && !picked.includes(to)) select(to, false)
  }
  const inList = () => !!document.activeElement?.closest('main [data-issue]')
  useShortcut('j', () => step(1), { repeat: true })
  useShortcut('k', () => step(-1), { repeat: true })
  useShortcut('ArrowDown', () => step(1), { repeat: true, when: inList })
  useShortcut('ArrowUp', () => step(-1), { repeat: true, when: inList })
  useShortcut('shift+ArrowDown', () => extend(1), { repeat: true, when: inList })
  useShortcut('shift+ArrowUp', () => extend(-1), { repeat: true, when: inList })
  useShortcut(onScreen.length ? 'mod+a' : undefined, () => setPicked(onScreen), { allowInInput: false })
  // Focus in the selection bar goes back to the row picked last, as the bar leaves with the selection.
  const clearSelection = () => {
    if (document.activeElement?.closest('[data-selection-bar]')) {
      const row = document.querySelector(`main [data-issue="${anchor.current}"]`) ?? document.querySelector('main [data-issue][data-selected]')
      const link = row?.querySelector('a')
      if (link) link.focus()
      else focusPage()
    }
    setPicked([])
  }
  useShortcut(selection.length > 0 ? 'Escape' : undefined, clearSelection)
  // Where rows can be dropped: each group, and each subgroup with its group's value too. Ungrouped, the whole list.
  const dropGroups: DropGroup[] =
    view.grouping === 'none'
      ? [{ id: 'all', label: 'All issues', issues: shown, defaults: {} }]
      : grouped.flatMap((group) => [group, ...group.subgroups.map((sub) => ({ ...sub, label: `${group.label}, ${sub.label}` }))])
  const drag = useListDrag(dropGroups, view.ordering)

  // list: the issues of the group the row shows in, in the list's own order, which Move up and Move down step through.
  const rows = (list: Issue[]) => <VirtualItems items={threaded(list)} draw={(one) => row(one, list)} height={ROW} gap={GAP} />
  const row = ({ issue, rails, narrowRails }: Threaded, list: Issue[]) => (
    <IssueRow
      key={issue.number}
      issue={issue}
      rails={rails}
      narrowRails={narrowRails}
      subIssues={counts.get(issue.number)}
      properties={view.properties}
      selected={isPicked.has(issue.number)}
      selection={selection}
      selecting={selection.length > 0}
      onSelect={(range) => select(issue.number, range)}
      drag={drag.row(issue, isPicked.has(issue.number) ? selection : [issue], list)}
    />
  )
  // Rows size by the list's own width, not the window's.
  const rowStyle = { '--key-width': keyWidth(shown) } as CSSProperties
  const bar = selection.length > 0 && (
    <div data-selection-bar className="sticky bottom-4 z-20 flex justify-center pt-2">
      <SelectionBar issues={selection} onClear={clearSelection} />
    </div>
  )

  const showOlder = () => {
    setView((current) => ({ ...current, completed: 'all' }))
    // The button leaves with the line.
    focusPage()
  }
  const olderLine = older > 0 && (
    <p className="flex shrink-0 items-center gap-2 px-2 text-sm text-pretty text-fg-muted">
      <span className="tabular-nums">
        {older} older completed {older === 1 ? 'issue' : 'issues'} hidden
      </span>
      <Button variant="ghost" size="sm" onClick={showOlder}>
        Show all
      </Button>
    </p>
  )

  const body = () => {
    // An empty list only means "no issues" once the server has answered.
    if (status === 'loading') return null
    // Once loaded, the issues stay through a failed refresh, which says so in a toast. People always hold at least you.
    if (status === 'error' && people.length === 0) return <EmptyState>Couldn’t load issues. Reload to try again.</EmptyState>

    // A month with nothing due still shows its days, to add to.
    if (calendar) {
      return (
        <IssueCalendar issues={shown} undated={matching.length - shown.length} picked={picked} selection={selection}>
          {olderLine && <div className="px-2 py-1">{olderLine}</div>}
          {bar}
        </IssueCalendar>
      )
    }

    if (shown.length === 0) {
      if (issues.length === 0) return <EmptyState>{emptyText}</EmptyState>
      const filtered = filterCount(view) > 0
      const showAll = () => {
        setView((current) => (filtered ? clearFilters(current) : { ...current, completed: 'all', showSubIssues: true }))
        // The button leaves with the message.
        if (filtered) focusFilterButton()
        else focusPage()
      }
      return (
        <>
          <EmptyState>
            {filtered ? 'No issues match these filters.' : 'The Display options hide every issue here.'}
            <span className="mt-3 flex justify-center">
              <Button size="sm" onClick={showAll}>
                {filtered ? 'Clear filters' : 'Show all issues'}
              </Button>
            </span>
          </EmptyState>
          {filtered && olderLine && <div className="flex justify-center">{olderLine}</div>}
        </>
      )
    }

    if (board) {
      return (
        <IssueBoard issues={shown} picked={picked} selection={selection}>
          {olderLine && <div className="px-2 pb-2">{olderLine}</div>}
          {bar}
        </IssueBoard>
      )
    }

    if (view.grouping === 'none') {
      return (
        <div data-group="all" style={rowStyle} className="@container flex flex-col gap-0.5 p-2">
          {rows(shown)}
          {olderLine}
          {bar}
          {drag.hint}
        </div>
      )
    }

    // A group's band and rows. A subgroup's band sits inside its group's, plain and indented; sub is its full name, "Group, Sub".
    const section = (group: Group, body: ReactNode, sub?: string) => {
      const Heading = sub ? 'h3' : 'h2'
      return (
        <Collapsible
          key={group.id}
          open={!view.collapsed.includes(group.id)}
          onOpenChange={(_, details) => {
            // A mouse click folds the group only on the chevron, every click however fast (the panel's height transition
            // reverses mid-way); the rest of the band takes a double-click. Keyboard and assistive tech clicks have
            // detail 0 and always fold.
            const click = details.event instanceof MouseEvent && details.event.detail > 0 ? details.event : null
            if (click && !onChevron(click.target)) return
            toggleGroup(group.id)
          }}
        >
          <div
            // A row dropped on the band goes to the top of the group, in Manual ordering.
            data-band
            onDoubleClick={(event) => {
              const target = event.target as Element
              if (onChevron(target) || target.closest('button:not([data-slot=collapsible-trigger])')) return
              toggleGroup(group.id)
            }}
            className={cn(
              'flex items-center gap-2 rounded-md pr-1.5 text-sm font-medium text-fg select-none',
              sub ? 'h-8 pl-4' : 'h-9 bg-sunken pl-2',
              !sub && group.tint && 'bg-linear-to-r to-60%',
              !sub && group.tint,
            )}
          >
            <Heading className="flex min-w-0 flex-1">
              <CollapsibleTrigger className="flex-1">
                {group.icon}
                {group.label}
                <span className="font-normal text-fg-muted tabular-nums">{group.issues.length}</span>
              </CollapsibleTrigger>
            </Heading>
            <Button variant="ghost" size="sm" aria-label={`New issue in ${sub ?? group.label}`} onClick={() => newIssue(group.defaults)}>
              <PlusIcon aria-hidden="true" />
            </Button>
          </div>
          <CollapsiblePanel>{body}</CollapsiblePanel>
        </Collapsible>
      )
    }

    return (
      <div style={rowStyle} className="@container flex flex-col gap-3 p-2">
        {grouped.map((group) => (
          // A drop target for dragged rows: dropping here sets the field the list is grouped by.
          <div
            key={group.id}
            data-group={group.id}
            data-over={drag.over(group.id)}
            className="rounded-md transition-colors duration-100 ease-out data-over:bg-accent-subtle"
          >
            {section(
              group,
              nested ? (
                <div className="flex flex-col gap-1 pt-1">
                  {group.subgroups.map((sub) => (
                    <div
                      key={sub.id}
                      data-group={sub.id}
                      data-over={drag.over(sub.id)}
                      className="rounded-md transition-colors duration-100 ease-out data-over:bg-accent-subtle"
                    >
                      {section(sub, <div className="pt-1">{rows(sub.issues)}</div>, `${group.label}, ${sub.label}`)}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="pt-1">{rows(group.issues)}</div>
              ),
            )}
          </div>
        ))}
        {olderLine}
        {bar}
        {drag.hint}
      </div>
    )
  }

  return (
    <>
      {/* Always there, so a screen reader hears each change of it. */}
      <p role="status" className="sr-only">
        {selection.length > 0 && `${selection.length} selected`}
      </p>
      {body()}
    </>
  )
}
