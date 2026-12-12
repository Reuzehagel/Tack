import { AdjustmentsHorizontalIcon, CalendarIcon, ExclamationCircleIcon, FunnelIcon, ListBulletIcon, PlusIcon, UserCircleIcon, ViewColumnsIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import Avatar from '@/design-system/components/avatar'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@/design-system/components/menu'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/design-system/components/popover'
import { SegmentedControl, SegmentedControlItem } from '@/design-system/components/segmented-control'
import Select from '@/design-system/components/select'
import Separator from '@/design-system/components/separator'
import Switch from '@/design-system/components/switch'
import { type Priority, useIssues, usePeople } from '@/data/issues'
import {
  type DisplayProperty,
  type DueFilter,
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
import { useNewIssue } from './new-issue'
import { UNASSIGNED, useLabelColor, priorityLabels } from './options'
import { cn } from '@/design-system/cn'
import PriorityIcon from './priority-icon'

const priorities: Priority[] = ['urgent', 'high', 'medium', 'low', 'none']

const dueFilters: { value: DueFilter; label: string; icon: ReactNode }[] = [
  { value: 'overdue', label: 'Overdue', icon: <ExclamationCircleIcon aria-hidden="true" className="text-fg-danger" /> },
  { value: 'today', label: 'Due today', icon: <CalendarIcon aria-hidden="true" /> },
]

const toggleFilter = (key: keyof ViewOptions['filters'], value: string) =>
  setView((current) => ({
    ...current,
    filters: { ...current.filters, [key]: toggleIn(current.filters[key] as string[], value) },
  }))

function FilterMenu() {
  const view = useView()
  const labels = [...new Set(useIssues().flatMap((issue) => issue.labels))].sort()
  const labelColor = useLabelColor()
  const people = usePeople()
  const count = filterCount(view)

  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" />}>
        <FunnelIcon aria-hidden="true" />
        <span className="max-sm:sr-only">Filter</span>
        {count > 0 && <Badge tone="accent">{count}</Badge>}
      </MenuTrigger>
      <MenuContent align="end" className="w-56">
        <MenuGroup>
          <MenuGroupLabel>Priority</MenuGroupLabel>
          {priorities.map((priority) => (
            <MenuCheckboxItem
              key={priority}
              value={`priority-${priority}`}
              closeOnSelect={false}
              checked={view.filters.priority.includes(priority)}
              onCheckedChange={() => toggleFilter('priority', priority)}
            >
              <PriorityIcon priority={priority} />
              {priorityLabels[priority]}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>Assignee</MenuGroupLabel>
          {[...people, { id: UNASSIGNED, name: 'Unassigned', avatarUrl: null }].map(
            (person) => (
              <MenuCheckboxItem
                key={person.id}
                value={`assignee-${person.id}`}
                closeOnSelect={false}
                checked={view.filters.assignee.includes(person.id)}
                onCheckedChange={() => toggleFilter('assignee', person.id)}
              >
                {person.id === UNASSIGNED ? <UserCircleIcon aria-hidden="true" /> : <Avatar name={person.name} src={person.avatarUrl} size="sm" />}
                {person.name}
              </MenuCheckboxItem>
            ),
          )}
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>Due date</MenuGroupLabel>
          {dueFilters.map(({ value, label, icon }) => (
            <MenuCheckboxItem
              key={value}
              value={`due-${value}`}
              closeOnSelect={false}
              checked={view.filters.due.includes(value)}
              onCheckedChange={() => toggleFilter('due', value)}
            >
              {icon}
              {label}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          <MenuGroupLabel>Labels</MenuGroupLabel>
          {labels.map((label) => (
            <MenuCheckboxItem
              key={label}
              value={`label-${label}`}
              closeOnSelect={false}
              checked={view.filters.labels.includes(label)}
              onCheckedChange={() => toggleFilter('labels', label)}
            >
              <span aria-hidden="true" className={cn('mx-1 size-2 shrink-0 rounded-full', labelColor(label))} />
              {label}
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
        {count > 0 && (
          <>
            <MenuSeparator />
            <MenuItem
              value="clear"
              onSelect={() => setView((current) => ({ ...current, filters: noFilters }))}
            >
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

const orderingOptions: { value: Ordering; label: string }[] = [
  { value: 'priority', label: 'Priority' },
  { value: 'updated', label: 'Last updated' },
  { value: 'created', label: 'Created' },
]

const propertyLabels: Record<DisplayProperty, string> = {
  priority: 'Priority',
  id: 'ID',
  status: 'Status',
  labels: 'Labels',
  due: 'Due date',
  assignee: 'Assignee',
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
            disabled={view.layout === 'board'}
            value={view.layout === 'board' ? 'status' : view.grouping}
            onValueChange={(grouping) => setView((current) => ({ ...current, grouping: grouping as Grouping }))}
            className="w-36"
          />
        </Row>
        <Row label="Ordering">
          <Select
            label="Ordering"
            items={orderingOptions}
            value={view.ordering}
            onValueChange={(ordering) => setView((current) => ({ ...current, ordering: ordering as Ordering }))}
            className="w-36"
          />
        </Row>
        <Separator />
        <Row label="Show completed issues">
          <Switch
            aria-label="Show completed issues"
            checked={view.showCompleted}
            onCheckedChange={(showCompleted) => setView((current) => ({ ...current, showCompleted }))}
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
                onClick={() => setView((current) => ({ ...current, properties: toggleIn(current.properties, property) }))}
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

export default function ViewControls() {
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
      <FilterMenu />
      <DisplayPopover />
      <Button size="sm" variant="ghost" onClick={() => newIssue()}>
        <PlusIcon aria-hidden="true" />
        <span className="max-sm:sr-only">New issue</span>
      </Button>
    </>
  )
}
