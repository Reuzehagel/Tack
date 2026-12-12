import {
  AdjustmentsHorizontalIcon,
  CalendarIcon,
  ExclamationCircleIcon,
  FolderIcon,
  FunnelIcon,
  ListBulletIcon,
  PlusIcon,
  TagIcon,
  UserCircleIcon,
  ViewColumnsIcon,
} from '@heroicons/react/16/solid'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import Input from '@/design-system/components/input'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/design-system/components/menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import { SegmentedControl, SegmentedControlItem } from '@/design-system/components/segmented-control'
import Select from '@/design-system/components/select'
import Separator from '@/design-system/components/separator'
import Switch from '@/design-system/components/switch'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { useShortcut } from '@/design-system/shortcuts'
import { today } from '@/design-system/day'
import { type Issue, useLabels, usePeople, useProjects } from '@/data/issues'
import {
  type Completed,
  type DisplayProperty,
  type Grouping,
  type Layout,
  type Ordering,
  type ViewOptions,
  filterCount,
  noFilters,
  setView,
  toggleIn,
  useView,
} from '@/data/view'
import { countBy, dueState, priorityOrder } from './list-view'
import { useNewIssue } from './new-issue'
import { UNASSIGNED, priorityLabels, statusOptions, useLabelColor } from './options'
import { cn } from '@/design-system/cn'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

type FieldKey = keyof ViewOptions['filters']
type FilterValue = string | number
type Field = { key: FieldKey; label: string; icon: ReactNode; values: { value: FilterValue; label: string; icon: ReactNode }[] }

const toggleFilter = (key: FieldKey, value: FilterValue) =>
  setView((current) => ({
    ...current,
    filters: { ...current.filters, [key]: toggleIn(current.filters[key] as FilterValue[], value) },
  }))

// Each field's values, with what an issue holds in it, for the counts beside them.
function useFields(): { fields: Field[]; valuesOf: Record<FieldKey, (issue: Issue) => FilterValue[]> } {
  const people = usePeople()
  const labelColor = useLabelColor()
  const day = today()
  const fields: Field[] = [
    { key: 'status', label: 'Status', icon: <StatusIcon status="in-progress" />, values: statusOptions },
    {
      key: 'priority',
      label: 'Priority',
      icon: <PriorityIcon priority="high" />,
      values: priorityOrder.map((priority) => ({ value: priority, label: priorityLabels[priority], icon: <PriorityIcon priority={priority} /> })),
    },
    {
      key: 'assignee',
      label: 'Assignee',
      icon: <UserCircleIcon aria-hidden="true" />,
      values: [
        ...people.map((person) => ({ value: person.id, label: person.name, icon: <Avatar name={person.name} src={person.avatarUrl} size="sm" /> })),
        { value: UNASSIGNED, label: 'Unassigned', icon: <UserCircleIcon aria-hidden="true" /> },
      ],
    },
    {
      key: 'labels',
      label: 'Labels',
      icon: <TagIcon aria-hidden="true" />,
      values: useLabels().map(({ name }) => ({
        value: name,
        label: name,
        icon: <span aria-hidden="true" className={cn('mx-1 size-2 shrink-0 rounded-full', labelColor(name))} />,
      })),
    },
    {
      key: 'project',
      label: 'Project',
      icon: <FolderIcon aria-hidden="true" />,
      values: useProjects().map((project) => ({ value: project.id, label: project.name, icon: <FolderIcon aria-hidden="true" /> })),
    },
    {
      key: 'due',
      label: 'Due date',
      icon: <CalendarIcon aria-hidden="true" />,
      values: [
        { value: 'overdue', label: 'Overdue', icon: <ExclamationCircleIcon aria-hidden="true" className="text-fg-danger" /> },
        { value: 'today', label: 'Due today', icon: <CalendarIcon aria-hidden="true" /> },
      ],
    },
  ]
  const valuesOf: Record<FieldKey, (issue: Issue) => FilterValue[]> = {
    status: (issue) => [issue.status],
    priority: (issue) => [issue.priority],
    assignee: (issue) => [issue.assigneeId ?? UNASSIGNED],
    labels: (issue) => issue.labels,
    project: (issue) => [issue.projectId],
    // As the due filter reads them: overdue is open and past due, today is due today whatever its status.
    due: (issue) => [...(dueState(issue, day) === 'overdue' ? ['overdue'] : []), ...(issue.dueDate === day ? ['today'] : [])],
  }
  return { fields, valuesOf }
}

const matches = (text: string, query: string) => text.toLowerCase().includes(query.trim().toLowerCase())

// Keys typed in the search stay there; arrow keys, Tab and Escape still move through and close the menu. Letters typed
// on an item go to the search instead of jumping to the item they start.
function keepTypingInSearch(event: KeyboardEvent, search: HTMLInputElement | null) {
  if (!search) return
  if (event.target === search) {
    if (!['ArrowDown', 'ArrowUp', 'Escape', 'Tab'].includes(event.key)) event.stopPropagation()
  } else if ((event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) || event.key === 'Backspace') {
    event.stopPropagation()
    search.focus()
  }
}

// One item per field, each opening its values with how many issues each would show. The search finds fields and values.
function FilterMenu({ issues }: { issues: Issue[] }) {
  const view = useView()
  const { fields, valuesOf } = useFields()
  const count = filterCount(view)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [touch, setTouch] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  // shortcut: read as the menu renders, so a window resized past sm while it's open keeps the old placement until it reopens.
  const narrow = window.matchMedia('(width < 40rem)').matches
  useShortcut('f', () => {
    setTouch(false)
    setOpen(true)
  })
  // ui-sdk focuses the menu's first item as it opens; the search takes it after, except on touch, where it would raise the keyboard.
  useEffect(() => {
    if (!open || touch) return
    const frame = requestAnimationFrame(() => search.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, touch])

  const checkbox = (field: Field, { value, label, icon }: Field['values'][number], counts: Map<FilterValue, number>, prefix?: string) => (
    <MenuCheckboxItem
      key={`${field.key}-${value}`}
      value={`${field.key}-${value}`}
      label={prefix ? `${prefix} ${label}` : label}
      closeOnSelect={false}
      checked={(view.filters[field.key] as FilterValue[]).includes(value)}
      onCheckedChange={() => toggleFilter(field.key, value)}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="pl-3 text-sm text-fg-muted tabular-nums">{counts.get(value) ?? 0}</span>
    </MenuCheckboxItem>
  )

  const sub = (field: Field, counts: Map<FilterValue, number>) => {
    const picked = view.filters[field.key].length
    return (
      <MenuSub key={field.key}>
        <MenuSubTrigger>
          {field.icon}
          {field.label}
          {picked > 0 && <span className="text-sm text-fg-muted tabular-nums">{picked}</span>}
        </MenuSubTrigger>
        {/* A phone has no room beside the menu, so the values drop down over it. */}
        <MenuSubContent className="w-60" {...(narrow && { side: 'bottom', align: 'end', alignOffset: 0 })}>
          {field.values.map((value) => checkbox(field, value, counts))}
        </MenuSubContent>
      </MenuSub>
    )
  }

  const results = fields.map((field) => {
    const counts = countBy(issues, view, field.key, valuesOf[field.key])
    if (!query.trim() || matches(field.label, query)) return sub(field, counts)
    const found = field.values.filter((value) => matches(value.label, query))
    return (
      found.length > 0 && (
        <MenuGroup key={field.key}>
          <MenuGroupLabel>{field.label}</MenuGroupLabel>
          {found.map((value) => checkbox(field, value, counts, field.label))}
        </MenuGroup>
      )
    )
  })

  return (
    <Menu
      open={open}
      onOpenChange={(next, details) => {
        setTouch(details.event instanceof PointerEvent && details.event.pointerType === 'touch')
        setOpen(next)
        if (!next) setQuery('')
      }}
    >
      <Tooltip shortcut="f">
        <TooltipTrigger render={<MenuTrigger render={<Button size="sm" />} />}>
          <FunnelIcon aria-hidden="true" />
          <span className="max-sm:sr-only">Filter</span>
          {count > 0 && <Badge tone="accent">{count}</Badge>}
        </TooltipTrigger>
        <TooltipContent>
          Filter
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
      <MenuContent align="end" className="w-60" onKeyDownCapture={(event) => keepTypingInSearch(event, search.current)}>
        <div className="p-1 pb-1.5">
          <Input
            ref={search}
            aria-label="Search filters"
            placeholder="Filter…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full"
          />
        </div>
        {results.some(Boolean) ? results : <p className="px-2 py-1.5 text-fg-muted">No matching filters</p>}
        {count > 0 && (
          <>
            <MenuSeparator />
            <MenuItem value="clear" onSelect={() => setView((current) => ({ ...current, filters: noFilters }))}>
              Clear filters
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

const groupingOptions: { value: Grouping; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'priority', label: 'Priority' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'none', label: 'No grouping' },
]

const subGroupingOptions = [...groupingOptions.slice(0, -1), { value: 'none', label: 'None' }]

const orderingOptions: { value: Ordering; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'priority', label: 'Priority' },
  { value: 'updated', label: 'Last updated' },
  { value: 'created', label: 'Created' },
]

const completedOptions: { value: Completed; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'week', label: 'Past week' },
  { value: 'none', label: 'None' },
]

const propertyLabels: Record<DisplayProperty, string> = {
  priority: 'Priority',
  id: 'ID',
  status: 'Status',
  labels: 'Labels',
  project: 'Project',
  due: 'Due date',
  assignee: 'Assignee',
  created: 'Created',
  updated: 'Updated',
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-fg-muted">{label}</span>
      {children}
    </div>
  )
}

function DisplayPopover() {
  const view = useView()
  const board = view.layout === 'board'
  const set = (patch: Partial<ViewOptions>) => setView((current) => ({ ...current, ...patch }))

  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" />}>
        <AdjustmentsHorizontalIcon aria-hidden="true" />
        <span className="max-sm:sr-only">Display</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex flex-col gap-3">
        <PopoverTitle className="sr-only">Display options</PopoverTitle>
        <Row label="Grouping">
          <Select
            label="Grouping"
            items={groupingOptions}
            // The board's columns are its grouping, always by status.
            disabled={board}
            value={board ? 'status' : view.grouping}
            onValueChange={(grouping) => set({ grouping: grouping as Grouping })}
            className="w-36"
          />
        </Row>
        <Row label="Sub-grouping">
          <Select
            label="Sub-grouping"
            items={subGroupingOptions.filter((option) => option.value !== view.grouping)}
            disabled={board || view.grouping === 'none'}
            value={board || view.subGrouping === view.grouping ? 'none' : view.subGrouping}
            onValueChange={(subGrouping) => set({ subGrouping: subGrouping as Grouping })}
            className="w-36"
          />
        </Row>
        <Row label="Ordering">
          <Select
            label="Ordering"
            items={orderingOptions}
            value={view.ordering}
            onValueChange={(ordering) => set({ ordering: ordering as Ordering })}
            className="w-36"
          />
        </Row>
        <Row label="Completed">
          <Select
            label="Completed issues"
            items={completedOptions}
            value={view.completed}
            onValueChange={(completed) => set({ completed: completed as Completed })}
            className="w-36"
          />
        </Row>
        <Separator />
        <Row label="Show sub-issues">
          <Switch aria-label="Show sub-issues" checked={view.showSubIssues} onCheckedChange={(showSubIssues) => set({ showSubIssues })} />
        </Row>
        <Row label="Show empty groups">
          <Switch
            aria-label="Show empty groups"
            disabled={board || view.grouping === 'none'}
            checked={view.showEmptyGroups}
            onCheckedChange={(showEmptyGroups) => set({ showEmptyGroups })}
          />
        </Row>
        <Separator />
        <div className="flex flex-col gap-2">
          <span className="text-fg-muted">Display properties</span>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(propertyLabels) as DisplayProperty[]).map((property) => (
              <Button
                key={property}
                size="sm"
                aria-pressed={view.properties.includes(property)}
                onClick={() => set({ properties: toggleIn(view.properties, property) })}
              >
                {propertyLabels[property]}
              </Button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}

// issues: the ones the page lists, before filters, for the counts in the filter menu.
export default function ViewControls({ issues }: { issues: Issue[] }) {
  const newIssue = useNewIssue()
  const view = useView()
  return (
    <>
      <SegmentedControl
        aria-label="Layout"
        value={view.layout}
        onValueChange={(layout) => setView((current) => ({ ...current, layout: layout as Layout }))}
      >
        <SegmentedControlItem value="list">
          <ListBulletIcon aria-hidden="true" />
          <span className="max-sm:sr-only">List</span>
        </SegmentedControlItem>
        <SegmentedControlItem value="board">
          <ViewColumnsIcon aria-hidden="true" />
          <span className="max-sm:sr-only">Board</span>
        </SegmentedControlItem>
      </SegmentedControl>
      <FilterMenu issues={issues} />
      <DisplayPopover />
      <Button size="sm" variant="ghost" onClick={() => newIssue()}>
        <PlusIcon aria-hidden="true" />
        <span className="max-sm:sr-only">New issue</span>
      </Button>
    </>
  )
}
