import {
  AdjustmentsHorizontalIcon,
  CalendarDaysIcon,
  CalendarIcon,
  ExclamationCircleIcon,
  FolderIcon,
  FunnelIcon,
  ListBulletIcon,
  PencilSquareIcon,
  TagIcon,
  UserCircleIcon,
  ViewColumnsIcon,
  XMarkIcon,
} from '@heroicons/react/16/solid'
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { type Issue, usePeople, useProjects } from '@/data/issues'
import {
  type Completed,
  type DisplayProperty,
  type FilterField,
  type Grouping,
  type Layout,
  type Ordering,
  type ViewOptions,
  clearFilter,
  clearFilters,
  filterCount,
  toggleExcluded,
  toggleFilter,
  toggleIn,
  useSetView,
  useView,
} from '@/data/view'
import { type FilterValue, countBy, priorityOrder } from './list-view'
import { filterButton, focusFilterButton } from './keep-focus'
import { useNewIssue } from './new-issue'
import { personOption, priorityOption, projectOption, statusOptions, unassignedOption, useLabelOptions } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

type FieldKey = FilterField
// plural: what several picked values are called on a chip ("3 labels").
type Field = { key: FieldKey; label: string; plural: string; icon: ReactNode; values: { value: FilterValue; label: string; icon: ReactNode }[] }

function useFields(): Field[] {
  const fields: Field[] = [
    { key: 'status', label: 'Status', plural: 'statuses', icon: <StatusIcon status="in-progress" />, values: statusOptions },
    {
      key: 'priority',
      label: 'Priority',
      plural: 'priorities',
      icon: <PriorityIcon priority="high" />,
      values: priorityOrder.map(priorityOption),
    },
    {
      key: 'assignee',
      label: 'Assignee',
      plural: 'people',
      icon: <UserCircleIcon aria-hidden="true" />,
      values: [...usePeople().map(personOption), { ...unassignedOption, icon: <UserCircleIcon aria-hidden="true" /> }],
    },
    {
      key: 'labels',
      label: 'Labels',
      plural: 'labels',
      icon: <TagIcon aria-hidden="true" />,
      values: useLabelOptions(),
    },
    {
      key: 'project',
      label: 'Project',
      plural: 'projects',
      icon: <FolderIcon aria-hidden="true" />,
      values: useProjects().map(projectOption),
    },
    {
      key: 'due',
      label: 'Due date',
      plural: 'due dates',
      icon: <CalendarIcon aria-hidden="true" />,
      values: [
        { value: 'overdue', label: 'Overdue', icon: <ExclamationCircleIcon aria-hidden="true" className="text-fg-danger" /> },
        { value: 'today', label: 'Due today', icon: <CalendarIcon aria-hidden="true" /> },
      ],
    },
  ]
  return fields
}

// One of a field's values as a checkbox, with how many issues hold it among those the other filters let through.
function valueItem(
  view: ViewOptions,
  field: Field,
  { value, label, icon }: Field['values'][number],
  counts: Map<FilterValue, number>,
  setView: ReturnType<typeof useSetView>,
  prefix?: string,
) {
  return (
    <MenuCheckboxItem
      key={`${field.key}-${value}`}
      value={`${field.key}-${value}`}
      label={prefix ? `${prefix} ${label}` : label}
      closeOnSelect={false}
      checked={(view.filters[field.key] as FilterValue[]).includes(value)}
      onCheckedChange={() => setView((current) => toggleFilter(current, field.key, value as never))}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="pl-3 text-sm text-fg-muted tabular-nums">{counts.get(value) ?? 0}</span>
    </MenuCheckboxItem>
  )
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

// A menu's w-60 and its gap to the menu beside it.
const MENU_WIDTH = 248

// One item per field, each opening its values with how many issues each would show. The search finds fields and values.
function FilterMenu({ issues }: { issues: Issue[] }) {
  const view = useView()
  const setView = useSetView()
  const fields = useFields()
  const count = filterCount(view)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [touch, setTouch] = useState(false)
  // Whether a submenu fits beside the menu, on either side; without room the values drop down over it.
  const [roomBeside, setRoomBeside] = useState(true)
  const search = useRef<HTMLInputElement>(null)
  // shortcut: measured as the menu opens, so a window resized while it's open keeps the old placement until it reopens.
  const show = (byTouch: boolean) => {
    const end = filterButton()?.getBoundingClientRect().right ?? 0
    setRoomBeside(end >= 2 * MENU_WIDTH || window.innerWidth - end >= MENU_WIDTH)
    setTouch(byTouch)
    setOpen(true)
  }
  useShortcut('f', () => show(false))
  // ui-sdk focuses the menu's first item as it opens; the search takes it after, except on touch, where it would raise the keyboard.
  useEffect(() => {
    if (!open || touch) return
    const frame = requestAnimationFrame(() => search.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, touch])

  const checkbox = (field: Field, value: Field['values'][number], counts: Map<FilterValue, number>, prefix?: string) =>
    valueItem(view, field, value, counts, setView, prefix)

  const sub = (field: Field, counts: Map<FilterValue, number>) => {
    const picked = view.filters[field.key].length
    return (
      <MenuSub key={field.key}>
        <MenuSubTrigger>
          {field.icon}
          {field.label}
          {picked > 0 && <span className="text-sm text-fg-muted tabular-nums">{picked}</span>}
        </MenuSubTrigger>
        {/* Dropped down over the menu, its items are in line with the menu's. */}
        <MenuSubContent className="w-60" {...(!roomBeside && { side: 'bottom', align: 'start' })}>
          {field.values.map((value) => checkbox(field, value, counts))}
        </MenuSubContent>
      </MenuSub>
    )
  }

  const results = fields.map((field) => {
    const counts = countBy(issues, view, field.key)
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
        if (next) return show(details.event instanceof PointerEvent && details.event.pointerType === 'touch')
        setOpen(false)
        setQuery('')
      }}
    >
      <Tooltip shortcut="f">
        <TooltipTrigger render={<MenuTrigger render={<Button size="sm" data-filter-button />} />}>
          <FunnelIcon aria-hidden="true" />
          <span className="@max-2xl:sr-only">Filter</span>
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
            <MenuItem value="clear" onSelect={() => setView(clearFilters)}>
              Clear filters
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  )
}

// One chip per field with values picked: the field, "is" or "is not" (a click switches), the values (a click opens them
// to change), and a button that removes the filter.
function FilterChip({ field, issues }: { field: Field; issues: Issue[] }) {
  const view = useView()
  const setView = useSetView()
  const picked = field.values.filter(({ value }) => (view.filters[field.key] as FilterValue[]).includes(value))
  const excluded = view.excluded.includes(field.key)
  const several = picked.length > 1
  const operator = excluded ? (several ? 'is none of' : 'is not') : several ? 'is any of' : 'is'
  // A value no longer listed (a deleted person, say) still counts, so the chip names how many there are.
  const count = view.filters[field.key].length
  const counts = countBy(issues, view, field.key)
  // Removed with focus in it, a chip hands it to the one beside it, or the Filter button after the last.
  const chip = useRef<HTMLDivElement>(null)
  useLayoutEffect(
    () => () => {
      if (!chip.current?.contains(document.activeElement)) return
      const beside = chip.current.nextElementSibling?.matches('[role=group]') ? chip.current.nextElementSibling : chip.current.previousElementSibling
      const button = beside?.querySelector<HTMLElement>(':scope > button:last-of-type')
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return
        if (button?.isConnected) button.focus()
        else focusFilterButton()
      })
    },
    [],
  )
  return (
    <div ref={chip} role="group" aria-label={`${field.label} filter`} className="flex h-6 items-center rounded-md bg-sunken px-0.5">
      <span className="flex items-center gap-1 px-1.5 text-sm text-fg-muted [&_svg]:size-4">
        {field.icon}
        {field.label}
      </span>
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="xs" onClick={() => setView((current) => toggleExcluded(current, field.key))} />}>
          {operator}
        </TooltipTrigger>
        <TooltipContent>{excluded ? 'Show only these' : 'Hide these instead'}</TooltipContent>
      </Tooltip>
      <Menu>
        <MenuTrigger render={<Button variant="ghost" size="xs" />}>
          {picked.length === 1 && picked[0]!.icon}
          <span className="max-w-48 truncate text-fg">{count === 1 && picked.length === 1 ? picked[0]!.label : `${count} ${field.plural}`}</span>
        </MenuTrigger>
        <MenuContent className="w-60">{field.values.map((value) => valueItem(view, field, value, counts, setView))}</MenuContent>
      </Menu>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              aria-label={`Remove ${field.label} filter`}
              onClick={() => setView((current) => clearFilter(current, field.key))}
            />
          }
        >
          <XMarkIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>Remove filter</TooltipContent>
      </Tooltip>
    </div>
  )
}

// The filters that are on, under the page header; nothing while none are. issues: the ones the page lists, before filters.
export function FilterBar({ issues }: { issues: Issue[] }) {
  const view = useView()
  const setView = useSetView()
  const fields = useFields()
  const active = fields.filter((field) => view.filters[field.key].length > 0)
  if (active.length === 0) return null
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-edge px-4 py-2">
      {active.map((field) => (
        <FilterChip key={field.key} field={field} issues={issues} />
      ))}
      <Button
        variant="ghost"
        size="xs"
        onClick={() => {
          setView(clearFilters)
          focusFilterButton()
        }}
      >
        Clear
      </Button>
    </div>
  )
}

const groupingOptions: { value: Grouping; label: string }[] = [
  { value: 'status', label: 'Status' },
  { value: 'priority', label: 'Priority' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'project', label: 'Project' },
  { value: 'none', label: 'No grouping' },
]

const subGroupingOptions = [...groupingOptions.slice(0, -1), { value: 'none', label: 'None' }]

const orderingOptions: { value: Ordering; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'priority', label: 'Priority' },
  { value: 'due', label: 'Due date' },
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
  const setView = useSetView()
  const board = view.layout === 'board'
  const calendar = view.layout === 'calendar'
  const fixed = board || calendar
  const set = (patch: Partial<ViewOptions>) => setView((current) => ({ ...current, ...patch }))

  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" />}>
        <AdjustmentsHorizontalIcon aria-hidden="true" />
        <span className="@max-2xl:sr-only">Display</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex flex-col gap-3">
        <PopoverTitle className="sr-only">Display options</PopoverTitle>
        <Row label="Grouping">
          <Select
            label="Grouping"
            items={groupingOptions}
            // The board's columns are its grouping, always by status; the calendar's days are its own.
            disabled={fixed}
            value={board ? 'status' : calendar ? 'none' : view.grouping}
            onValueChange={(grouping) => set({ grouping: grouping as Grouping })}
            className="w-36"
          />
        </Row>
        <Row label="Sub-grouping">
          <Select
            label="Sub-grouping"
            items={subGroupingOptions.filter((option) => option.value !== view.grouping)}
            disabled={fixed || view.grouping === 'none'}
            value={fixed || view.subGrouping === view.grouping ? 'none' : view.subGrouping}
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
            disabled={fixed || view.grouping === 'none'}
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
                // A day has room for a status and a title.
                disabled={calendar}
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

// issues: the ones the page lists, before filters, for the counts in the filter menu. The buttons are icons alone while
// the page header, their container, is too narrow for the words beside a title.
export default function ViewControls({ issues }: { issues: Issue[] }) {
  const newIssue = useNewIssue()
  const view = useView()
  const setView = useSetView()
  return (
    <>
      <SegmentedControl
        aria-label="Layout"
        value={view.layout}
        onValueChange={(layout) => setView((current) => ({ ...current, layout: layout as Layout }))}
      >
        <SegmentedControlItem value="list">
          <ListBulletIcon aria-hidden="true" />
          <span className="@max-2xl:sr-only">List</span>
        </SegmentedControlItem>
        <SegmentedControlItem value="board">
          <ViewColumnsIcon aria-hidden="true" />
          <span className="@max-2xl:sr-only">Board</span>
        </SegmentedControlItem>
        <SegmentedControlItem value="calendar">
          <CalendarDaysIcon aria-hidden="true" />
          <span className="@max-2xl:sr-only">Calendar</span>
        </SegmentedControlItem>
      </SegmentedControl>
      <FilterMenu issues={issues} />
      <DisplayPopover />
      {/* The sidebar's button, on a phone, where the sidebar is behind the menu. */}
      <Button size="sm" variant="ghost" aria-label="New issue" onClick={() => newIssue()} className="md:hidden">
        <PencilSquareIcon aria-hidden="true" />
      </Button>
    </>
  )
}
