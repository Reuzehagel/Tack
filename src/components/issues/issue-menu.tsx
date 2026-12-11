import { ArrowTopRightOnSquareIcon, ClipboardIcon, TagIcon, UserCircleIcon } from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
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
import { toast } from '@/design-system/components/toast'
import { type Issue, type Priority, type Status, issueKey, updateIssue } from '@/data/issues'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'
import { priorityOptions, statusOptions, UNASSIGNED, useAssigneeOptions, useLabelOptions } from './options'

const issueUrl = (issue: Issue) => new URL(`/issues/${issue.number}`, window.location.origin).href

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(`Copied ${what}`)
  } catch {
    toast(`Couldn't copy ${what}`)
  }
}

// Right-click (or Shift+F10, or a long press) anywhere in `children` for the issue's actions.
export default function IssueMenu({ issue, className, children }: { issue: Issue; className: string; children: ReactNode }) {
  const assigneeOptions = useAssigneeOptions()
  const labelOptions = useLabelOptions()

  return (
    <Menu>
      <MenuContextTrigger className={className}>{children}</MenuContextTrigger>
      <MenuContent>
        <MenuSub>
          <MenuSubTrigger>
            <StatusIcon status={issue.status} />
            Status
          </MenuSubTrigger>
          <MenuSubContent>
            <MenuRadioGroup
              value={issue.status}
              onValueChange={(status) => updateIssue(issue.number, { status: status as Status })}
            >
              {statusOptions.map((option) => (
                <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
                  {option.icon}
                  {option.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubContent>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger>
            <PriorityIcon priority={issue.priority} />
            Priority
          </MenuSubTrigger>
          <MenuSubContent>
            <MenuRadioGroup
              value={issue.priority}
              onValueChange={(priority) => updateIssue(issue.number, { priority: priority as Priority })}
            >
              {priorityOptions.map((option) => (
                <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
                  {option.icon}
                  {option.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubContent>
        </MenuSub>
        <MenuSub>
          <MenuSubTrigger>
            <UserCircleIcon aria-hidden="true" />
            Assignee
          </MenuSubTrigger>
          <MenuSubContent>
            <MenuRadioGroup
              value={issue.assigneeId ?? UNASSIGNED}
              onValueChange={(id) => updateIssue(issue.number, { assigneeId: id === UNASSIGNED ? null : id })}
            >
              {assigneeOptions.map((option) => (
                <MenuRadioItem key={option.value} value={option.value} label={option.label} closeOnSelect>
                  {option.icon}
                  {option.label}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubContent>
        </MenuSub>
        {labelOptions.length > 0 && (
          <MenuSub>
            <MenuSubTrigger>
              <TagIcon aria-hidden="true" />
              Labels
            </MenuSubTrigger>
            <MenuSubContent>
              {labelOptions.map((option) => (
                <MenuCheckboxItem
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  checked={issue.labels.includes(option.value)}
                  onCheckedChange={(checked) =>
                    updateIssue(issue.number, {
                      labels: checked ? [...issue.labels, option.value] : issue.labels.filter((name) => name !== option.value),
                    })
                  }
                >
                  {option.icon}
                  {option.label}
                </MenuCheckboxItem>
              ))}
            </MenuSubContent>
          </MenuSub>
        )}
        <MenuSeparator />
        <MenuSub>
          <MenuSubTrigger>
            <ClipboardIcon aria-hidden="true" />
            Copy
          </MenuSubTrigger>
          <MenuSubContent>
            <MenuItem onSelect={() => copy(issueKey(issue), 'ID')}>Copy ID</MenuItem>
            <MenuItem onSelect={() => copy(issue.title, 'title')}>Copy title</MenuItem>
            <MenuItem onSelect={() => copy(issueUrl(issue), 'link')}>Copy link</MenuItem>
          </MenuSubContent>
        </MenuSub>
        <MenuItem onSelect={() => window.open(issueUrl(issue), '_blank', 'noopener')}>
          <ArrowTopRightOnSquareIcon aria-hidden="true" />
          Open in new tab
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
