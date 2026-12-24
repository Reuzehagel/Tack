import { CalendarIcon, EllipsisHorizontalIcon, TagIcon, UserCircleIcon, XMarkIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import type { Issue } from '@/data/issues'
import Button from '@/design-system/components/button'
import { Menu, MenuContent, MenuTrigger } from '@/design-system/components/menu'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { DueDateItems } from './due-date'
import { AssigneeItems, LabelItems, PriorityItems, StatusItems } from './issue-menu'
import { useOpenCommands } from './issue-keys'
import { useLabelOptions } from './options'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

// Below sm the names go to screen readers only, so the bar fits a phone.
function FieldMenu({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Menu>
      <MenuTrigger render={<Button variant="ghost" size="sm" />}>
        {icon}
        <span className="max-sm:sr-only">{label}</span>
      </MenuTrigger>
      <MenuContent>{children}</MenuContent>
    </Menu>
  )
}

// Floats under the list while rows are selected, and changes every selected issue at once.
export default function SelectionBar({ issues, onClear }: { issues: Issue[]; onClear: () => void }) {
  const hasLabels = useLabelOptions().length > 0
  const openCommands = useOpenCommands()
  return (
    <div role="toolbar" aria-label="Selected issues" className="flex items-center gap-1 rounded-lg bg-raised p-1 shadow-md">
      <span className="px-2 text-sm text-fg tabular-nums">{issues.length} selected</span>
      <FieldMenu label="Status" icon={<StatusIcon status="todo" />}>
        <StatusItems issues={issues} />
      </FieldMenu>
      <FieldMenu label="Priority" icon={<PriorityIcon priority="high" />}>
        <PriorityItems issues={issues} />
      </FieldMenu>
      <FieldMenu label="Assignee" icon={<UserCircleIcon aria-hidden="true" />}>
        <AssigneeItems issues={issues} />
      </FieldMenu>
      {hasLabels && (
        <FieldMenu label="Labels" icon={<TagIcon aria-hidden="true" />}>
          <LabelItems issues={issues} />
        </FieldMenu>
      )}
      <FieldMenu label="Due date" icon={<CalendarIcon aria-hidden="true" />}>
        <DueDateItems issues={issues} />
      </FieldMenu>
      <Tooltip shortcut="mod+k">
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label="More actions"
              onClick={() =>
                openCommands(
                  undefined,
                  issues.map((issue) => issue.number),
                )
              }
            />
          }
        >
          <EllipsisHorizontalIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>
          More actions
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
      <Tooltip shortcut="Escape">
        <TooltipTrigger render={<Button variant="ghost" size="sm" aria-label="Clear selection" onClick={onClear} />}>
          <XMarkIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>
          Clear selection
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
