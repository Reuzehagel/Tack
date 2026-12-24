import {
  ArrowDownIcon,
  ArrowTopRightOnSquareIcon,
  ArrowTurnLeftUpIcon,
  ArrowUpIcon,
  CalendarIcon,
  ClipboardIcon,
  FolderIcon,
  TagIcon,
  UserCircleIcon,
} from '@heroicons/react/16/solid'
import { type ComponentProps, type ReactNode, useRef, useState } from 'react'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuContextTrigger,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
} from '@/design-system/components/menu'
import { type Issue, type Priority, type Status, updateIssue, useProjects } from '@/data/issues'
import { branchName, copy, issueUrl } from './copy'
import { DueDateItems } from './due-date'
import { issueKeys, useOpenCommands } from './issue-keys'
import { useFollowFocus } from './keep-focus'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'
import { priorityOptions, statusOptions, UNASSIGNED, useAssigneeOptions, useLabelOptions } from './options'

// One value when every issue shares it; '' (no option) when they differ.
const shared = <T extends string>(values: T[]) => (values.every((value) => value === values[0]) ? (values[0] ?? '') : '')
const updateAll = (issues: Issue[], patch: Parameters<typeof updateIssue>[1]) => issues.forEach((issue) => updateIssue(issue.number, patch))

function RadioItems({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string; icon: ReactNode }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <MenuRadioGroup value={value} onValueChange={onChange}>
      {options.map((option) => (
        <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
          {option.icon}
          {option.label}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

// The field pickers, for one issue or several at once. The row menu shows them as submenus, the selection bar as menus.
export function StatusItems({ issues }: { issues: Issue[] }) {
  return (
    <RadioItems
      options={statusOptions}
      value={shared(issues.map((issue) => issue.status))}
      onChange={(status) => updateAll(issues, { status: status as Status })}
    />
  )
}

export function PriorityItems({ issues }: { issues: Issue[] }) {
  return (
    <RadioItems
      options={priorityOptions}
      value={shared(issues.map((issue) => issue.priority))}
      onChange={(priority) => updateAll(issues, { priority: priority as Priority })}
    />
  )
}

export function AssigneeItems({ issues }: { issues: Issue[] }) {
  return (
    <RadioItems
      options={useAssigneeOptions()}
      value={shared(issues.map((issue) => issue.assigneeId ?? UNASSIGNED))}
      onChange={(id) => updateAll(issues, { assigneeId: id === UNASSIGNED ? null : id })}
    />
  )
}

export function LabelItems({ issues }: { issues: Issue[] }) {
  return useLabelOptions().map((option) => (
    <MenuCheckboxItem
      key={option.value}
      value={option.value}
      label={option.label}
      checked={issues.every((issue) => issue.labels.includes(option.value))}
      onCheckedChange={(checked) =>
        issues.forEach((issue) =>
          updateIssue(issue.number, {
            labels: checked ? [...new Set([...issue.labels, option.value])] : issue.labels.filter((name) => name !== option.value),
          }),
        )
      }
    >
      {option.icon}
      {option.label}
    </MenuCheckboxItem>
  ))
}

// Right-click (or Shift+F10, or a long press) anywhere in `children` for the issue's actions. `issues`: what the field
// pickers change, the whole selection when the issue is part of one, else only the issue. `move` adds Move up and Move
// down (Manual ordering, the keyboard's way to drag), each disabled when it's undefined. `data-dragging` marks the
// issue while it's dragged, and closes the menu: a touch drag starts from the long press that opened it.
export default function IssueMenu({
  issue,
  issues,
  selected,
  move,
  className,
  children,
  'data-dragging': dragging,
  ...props
}: Omit<ComponentProps<typeof MenuContextTrigger>, 'className' | 'children'> & {
  issue: Issue
  issues: Issue[]
  selected?: boolean
  move?: { up?: () => void; down?: () => void }
  className: string
  children: ReactNode
  'data-dragging'?: boolean
}) {
  const hasLabels = useLabelOptions().length > 0
  const hasProjects = useProjects().filter((project) => !project.archived).length > 1
  const openCommands = useOpenCommands()
  const numbers = issues.map((one) => one.number)
  const [open, setOpen] = useState(false)
  if (dragging && open) setOpen(false)
  const item = useRef<HTMLDivElement>(null)
  useFollowFocus(item, issue.number, 'main [data-issue]')

  return (
    <>
      <Menu open={open} onOpenChange={setOpen}>
        <MenuContextTrigger
          {...props}
          ref={item}
          data-issue={issue.number}
          data-selected={selected || undefined}
          data-dragging={dragging}
          className={className}
        >
          {children}
        </MenuContextTrigger>
        {/* Closed by a drag, focus goes nowhere: returned, it lands on the next row's checkbox and rings it. */}
        <MenuContent finalFocus={dragging ? 'none' : 'trigger'}>
          <MenuSub>
            <MenuSubTrigger shortcut={issueKeys.status.keys}>
              <StatusIcon status={issue.status} />
              Status
            </MenuSubTrigger>
            <MenuSubContent>
              <StatusItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger shortcut={issueKeys.priority.keys}>
              <PriorityIcon priority={issue.priority} />
              Priority
            </MenuSubTrigger>
            <MenuSubContent>
              <PriorityItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger shortcut={issueKeys.assignee.keys}>
              <UserCircleIcon aria-hidden="true" />
              Assignee
            </MenuSubTrigger>
            <MenuSubContent>
              <AssigneeItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          {hasProjects && (
            <MenuItem shortcut={issueKeys.project.keys} onSelect={() => openCommands('project', numbers)}>
              <FolderIcon aria-hidden="true" />
              Move to project…
            </MenuItem>
          )}
          <MenuItem onSelect={() => openCommands('parent', numbers)}>
            <ArrowTurnLeftUpIcon aria-hidden="true" />
            Parent issue…
          </MenuItem>
          {hasLabels && (
            <MenuSub>
              <MenuSubTrigger shortcut={issueKeys.labels.keys}>
                <TagIcon aria-hidden="true" />
                Labels
              </MenuSubTrigger>
              <MenuSubContent>
                <LabelItems issues={issues} />
              </MenuSubContent>
            </MenuSub>
          )}
          <MenuSub>
            <MenuSubTrigger shortcut={issueKeys.due.keys}>
              <CalendarIcon aria-hidden="true" />
              Due date
            </MenuSubTrigger>
            <MenuSubContent>
              <DueDateItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          {move && (
            <>
              <MenuSeparator />
              <MenuItem disabled={!move.up} onSelect={move.up}>
                <ArrowUpIcon aria-hidden="true" />
                Move up
              </MenuItem>
              <MenuItem disabled={!move.down} onSelect={move.down}>
                <ArrowDownIcon aria-hidden="true" />
                Move down
              </MenuItem>
            </>
          )}
          {issues.length === 1 && (
            <>
              <MenuSeparator />
              <MenuSub>
                <MenuSubTrigger>
                  <ClipboardIcon aria-hidden="true" />
                  Copy
                </MenuSubTrigger>
                <MenuSubContent>
                  <MenuItem shortcut={issueKeys.id.keys} onSelect={() => copy(issue.key, 'ID')}>
                    Copy ID
                  </MenuItem>
                  <MenuItem onSelect={() => copy(issue.title, 'title')}>Copy title</MenuItem>
                  <MenuItem shortcut={issueKeys.link.keys} onSelect={() => copy(issueUrl(issue), 'link')}>
                    Copy link
                  </MenuItem>
                  <MenuItem shortcut={issueKeys.branch.keys} onSelect={() => copy(branchName(issue), 'branch name')}>
                    Copy git branch name
                  </MenuItem>
                </MenuSubContent>
              </MenuSub>
              <MenuItem onSelect={() => window.open(issueUrl(issue), '_blank', 'noopener')}>
                <ArrowTopRightOnSquareIcon aria-hidden="true" />
                Open in new tab
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
    </>
  )
}
