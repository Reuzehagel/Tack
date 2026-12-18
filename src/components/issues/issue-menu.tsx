import {
  ArrowDownIcon,
  ArrowTopRightOnSquareIcon,
  ArrowTurnLeftUpIcon,
  ArrowUpIcon,
  CalendarIcon,
  ClipboardIcon,
  TagIcon,
  UserCircleIcon,
} from '@heroicons/react/16/solid'
import { type ComponentProps, type ReactNode, useState } from 'react'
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
import { type Issue, type Priority, type Status, updateIssue } from '@/data/issues'
import { branchName, copy } from './copy'
import { DueDateItems } from './due-date'
import ParentDialog from './parent-dialog'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'
import { priorityOptions, statusOptions, UNASSIGNED, useAssigneeOptions, useLabelOptions } from './options'

const issueUrl = (issue: Issue) => new URL(`/issues/${issue.key.toLowerCase()}`, window.location.origin).href

// One value when every issue shares it; '' (no option) when they differ.
const shared = <T extends string>(values: T[]) => (values.every((value) => value === values[0]) ? (values[0] ?? '') : '')
const updateAll = (issues: Issue[], patch: Parameters<typeof updateIssue>[1]) => issues.forEach((issue) => updateIssue(issue.number, patch))

// The field pickers, for one issue or several at once. The row menu shows them as submenus, the selection bar as menus.
export function StatusItems({ issues }: { issues: Issue[] }) {
  return (
    <MenuRadioGroup value={shared(issues.map((issue) => issue.status))} onValueChange={(status) => updateAll(issues, { status: status as Status })}>
      {statusOptions.map((option) => (
        <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
          {option.icon}
          {option.label}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

export function PriorityItems({ issues }: { issues: Issue[] }) {
  return (
    <MenuRadioGroup
      value={shared(issues.map((issue) => issue.priority))}
      onValueChange={(priority) => updateAll(issues, { priority: priority as Priority })}
    >
      {priorityOptions.map((option) => (
        <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
          {option.icon}
          {option.label}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

export function AssigneeItems({ issues }: { issues: Issue[] }) {
  const assigneeOptions = useAssigneeOptions()
  return (
    <MenuRadioGroup
      value={shared(issues.map((issue) => issue.assigneeId ?? UNASSIGNED))}
      onValueChange={(id) => updateAll(issues, { assigneeId: id === UNASSIGNED ? null : id })}
    >
      {assigneeOptions.map((option) => (
        <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
          {option.icon}
          {option.label}
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  )
}

// A label is checked when every issue has it; checking it adds it to all, unchecking removes it from all.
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

// Right-click (or Shift+F10, or a long press) anywhere in `children` for the issue's actions. When the issue is part of
// a selection, pass the selection as `issues`: the field pickers then change all of them. `move` adds Move up and Move
// down (Manual ordering, the keyboard's way to drag), each disabled when it's undefined. `data-dragging` marks the
// issue while it's dragged, and closes the menu: a touch drag starts from the long press that opened it.
export default function IssueMenu({
  issue,
  issues = [issue],
  selected,
  move,
  className,
  children,
  'data-dragging': dragging,
  ...props
}: Omit<ComponentProps<typeof MenuContextTrigger>, 'className' | 'children'> & {
  issue: Issue
  issues?: Issue[]
  selected?: boolean
  move?: { up?: () => void; down?: () => void }
  className: string
  children: ReactNode
  'data-dragging'?: boolean
}) {
  const hasLabels = useLabelOptions().length > 0
  const [choosingParent, setChoosingParent] = useState(false)
  const [open, setOpen] = useState(false)
  if (dragging && open) setOpen(false)

  return (
    <>
      <Menu open={open} onOpenChange={setOpen}>
        <MenuContextTrigger {...props} data-issue={issue.number} data-selected={selected || undefined} data-dragging={dragging} className={className}>
          {children}
        </MenuContextTrigger>
        {/* Closed by a drag, focus goes nowhere: returned, it lands on the next row's checkbox and rings it. */}
        <MenuContent finalFocus={dragging ? 'none' : 'trigger'}>
          <MenuSub>
            <MenuSubTrigger>
              <StatusIcon status={issue.status} />
              Status
            </MenuSubTrigger>
            <MenuSubContent>
              <StatusItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <PriorityIcon priority={issue.priority} />
              Priority
            </MenuSubTrigger>
            <MenuSubContent>
              <PriorityItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          <MenuSub>
            <MenuSubTrigger>
              <UserCircleIcon aria-hidden="true" />
              Assignee
            </MenuSubTrigger>
            <MenuSubContent>
              <AssigneeItems issues={issues} />
            </MenuSubContent>
          </MenuSub>
          <MenuItem onSelect={() => setChoosingParent(true)}>
            <ArrowTurnLeftUpIcon aria-hidden="true" />
            Parent issue…
          </MenuItem>
          {hasLabels && (
            <MenuSub>
              <MenuSubTrigger>
                <TagIcon aria-hidden="true" />
                Labels
              </MenuSubTrigger>
              <MenuSubContent>
                <LabelItems issues={issues} />
              </MenuSubContent>
            </MenuSub>
          )}
          <MenuSub>
            <MenuSubTrigger>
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
                  <MenuItem onSelect={() => copy(issue.key, 'ID')}>Copy ID</MenuItem>
                  <MenuItem onSelect={() => copy(issue.title, 'title')}>Copy title</MenuItem>
                  <MenuItem onSelect={() => copy(issueUrl(issue), 'link')}>Copy link</MenuItem>
                  <MenuItem shortcut="mod+shift+." onSelect={() => copy(branchName(issue), 'branch name')}>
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
      {choosingParent && <ParentDialog issues={issues} onClose={() => setChoosingParent(false)} />}
    </>
  )
}
