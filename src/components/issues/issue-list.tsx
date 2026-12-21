import { FolderIcon, PlusIcon, UserCircleIcon } from '@heroicons/react/16/solid'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from '@/design-system/cn'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@/design-system/components/collapsible'
import { type Issue, type Person, type Project, isCompleted, statusOrder, useIssues, useIssuesStatus, usePeople, useProjects } from '@/data/issues'
import { type ViewOptions, rememberListOrder, setView, toggleIn, useView } from '@/data/view'
import { useShortcut } from '@/design-system/shortcuts'
import IssueBoard from './issue-board'
import IssueRow from './issue-row'
import { byColumn, groupedProjects, nest, ordered, priorityOrder, visible } from './list-view'
import { type DropGroup, useListDrag } from './list-drag'
import { type NewIssueDefaults, useNewIssue } from './new-issue'
import { UNASSIGNED, priorityLabels, statusLabels, statusTints } from './options'
import PriorityIcon from './priority-icon'
import SelectionBar from './selection-bar'
import StatusIcon from './status-icon'
import { type Threaded, subIssueCounts, threaded } from './threaded'
import EmptyState from '@/design-system/components/empty-state'

type Group = DropGroup & { icon: ReactNode; defaults: NewIssueDefaults; tint?: string }

function groups(issues: Issue[], grouping: ViewOptions['grouping'], people: Person[], projects: Project[]): Group[] {
  if (grouping === 'status') {
    return statusOrder.map((status) => ({
      id: `status:${status}`,
      label: statusLabels[status],
      icon: <StatusIcon status={status} />,
      issues: issues.filter((issue) => issue.status === status),
      defaults: { status },
      patch: { status },
      tint: statusTints[status],
    }))
  }
  if (grouping === 'priority') {
    return priorityOrder.map((priority) => ({
      id: `priority:${priority}`,
      label: priorityLabels[priority],
      icon: <PriorityIcon priority={priority} />,
      issues: issues.filter((issue) => issue.priority === priority),
      defaults: { priority },
      patch: { priority },
    }))
  }
  if (grouping === 'assignee') {
    return [
      ...people.map((person) => ({
        id: `assignee:${person.id}`,
        label: person.name,
        icon: <Avatar name={person.name} src={person.avatarUrl} agent={person.agent} size="sm" className="-mx-0.5" />,
        issues: issues.filter((issue) => issue.assigneeId === person.id),
        defaults: { assignee: person.id },
        patch: { assigneeId: person.id },
      })),
      {
        id: `assignee:${UNASSIGNED}`,
        label: 'Unassigned',
        icon: <UserCircleIcon aria-hidden="true" className="size-4 text-fg-subtle" />,
        issues: issues.filter((issue) => issue.assigneeId === null),
        defaults: {},
        patch: { assigneeId: null },
      },
    ]
  }
  if (grouping === 'project') {
    return groupedProjects(projects, issues).map((project) => ({
      id: `project:${project.id}`,
      label: project.name,
      icon: <FolderIcon aria-hidden="true" className="size-4 text-fg-muted" />,
      issues: issues.filter((issue) => issue.projectId === project.id),
      defaults: { projectId: project.id },
      patch: { projectId: project.id },
    }))
  }
  return [{ id: 'all', label: 'All issues', icon: null, issues, defaults: {}, patch: {} }]
}

const toggleGroup = (id: string) => setView((current) => ({ ...current, collapsed: toggleIn(current.collapsed, id) }))
// A list's issues in the order its rows show, each sub-issue under its parent.
const inOrder = (issues: Issue[]) => threaded(issues).map((row) => row.issue)
const onChevron = (target: EventTarget | null) => target instanceof Element && target.closest('[data-slot=collapsible-chevron]') !== null

export default function IssueList({ issues, emptyText }: { issues: Issue[]; emptyText: string }) {
  const view = useView()
  const newIssue = useNewIssue()
  const status = useIssuesStatus()
  const people = usePeople()
  const projects = useProjects()
  const counts = subIssueCounts(useIssues())
  const shown = ordered(visible(issues, view), view.ordering)
  const board = view.layout === 'board'
  // The board's columns are its grouping, and no column folds.
  const flat = board || view.grouping === 'none'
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
  // A group's rows as they show: inside its subgroups, when it has them.
  const rowsOf = (group: (typeof grouped)[number], open: (id: string) => boolean = () => true) =>
    nested ? group.subgroups.filter((sub) => open(sub.id)).flatMap((sub) => inOrder(sub.issues)) : inOrder(group.issues)
  const order = (board ? byColumn(shown) : flat ? inOrder(shown) : grouped.flatMap((group) => rowsOf(group))).map((issue) => issue.number)
  const orderKey = order.join(',')
  useEffect(() => rememberListOrder(orderKey ? orderKey.split(',').map(Number) : []), [orderKey])

  // Selected issue numbers. Ones the list no longer shows stay out of it, without being forgotten.
  const [picked, setPicked] = useState<number[]>([])
  const anchor = useRef<number | null>(null)
  const selection = shown.filter((issue) => picked.includes(issue.number))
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
    const row = document.activeElement?.closest('[data-issue]') ?? document.querySelector('[data-issue]:hover')
    if (row instanceof HTMLElement) select(Number(row.dataset.issue), false)
  })
  useShortcut(selection.length > 0 ? 'Escape' : undefined, () => setPicked([]))
  // Where rows can be dropped: each group, and each subgroup with its group's value too. Ungrouped, the whole list.
  const dropGroups: DropGroup[] =
    view.grouping === 'none'
      ? [{ id: 'all', label: 'All issues', issues: shown, patch: {} }]
      : grouped.flatMap((group) => [
          group,
          ...group.subgroups.map((sub) => ({ ...sub, label: `${group.label}, ${sub.label}`, patch: { ...group.patch, ...sub.patch } })),
        ])
  const drag = useListDrag(dropGroups, view.ordering)

  // list: the issues of the group the row shows in, in the list's own order, which Move up and Move down step through.
  const rows = (list: Issue[]) => threaded(list).map((one) => row(one, list))
  const row = ({ issue, rails }: Threaded, list: Issue[]) => (
    <IssueRow
      key={issue.number}
      issue={issue}
      rails={rails}
      subIssues={counts.get(issue.number)}
      properties={view.properties}
      selected={picked.includes(issue.number)}
      selection={selection}
      selecting={selection.length > 0}
      onSelect={(range) => select(issue.number, range)}
      drag={drag.row(issue, picked.includes(issue.number) ? selection : [issue], list)}
    />
  )
  const bar = selection.length > 0 && (
    <div className="sticky bottom-4 z-20 flex justify-center pt-2">
      <SelectionBar issues={selection} onClear={() => setPicked([])} />
    </div>
  )

  // An empty list only means "no issues" once the server has answered.
  if (status === 'loading') return null
  if (status === 'error') return <EmptyState>Couldn’t load issues. Reload to try again.</EmptyState>

  if (shown.length === 0) {
    return <EmptyState>{issues.length === 0 ? emptyText : 'No issues match these filters.'}</EmptyState>
  }

  if (board) {
    return (
      <IssueBoard issues={shown} picked={picked} selection={selection}>
        {bar}
      </IssueBoard>
    )
  }

  if (view.grouping === 'none') {
    return (
      <div data-group="all" className="flex flex-col gap-0.5 p-2">
        {rows(shown)}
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
    <div className="flex flex-col gap-3 p-2">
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
                    {section(sub, <div className="flex flex-col gap-0.5 pt-1">{rows(sub.issues)}</div>, `${group.label}, ${sub.label}`)}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-0.5 pt-1">{rows(group.issues)}</div>
            ),
          )}
        </div>
      ))}
      {bar}
      {drag.hint}
    </div>
  )
}
