import {
  ArrowTurnLeftUpIcon,
  CalendarIcon,
  ClipboardIcon,
  FolderIcon,
  LinkIcon,
  MinusCircleIcon,
  PlusIcon,
  TagIcon,
  UserCircleIcon,
  UserIcon,
  XMarkIcon,
} from '@heroicons/react/16/solid'
import type { ReactNode } from 'react'
import { type Issue, type RelationType, createLabel, setRelation, updateIssue, useIssues, useProjects } from '@/data/issues'
import { getMe } from '@/data/session'
import type { CommandPaletteGroup, CommandPaletteItem, CommandPalettePage } from '@/design-system/components/command-palette'
import { toast } from '@/design-system/components/toast'
import { dayLabel, fromToday, typedDay } from '@/design-system/day'
import { keyLabels } from '@/design-system/shortcuts'
import { branchName, copy, issueUrl } from './copy'
import { presets } from './due-presets'
import { type IssueKey, type IssuePage, issueKeys } from './issue-keys'
import { useNewIssue } from './new-issue'
import { UNASSIGNED, priorityOptions, projectOption, relationLabels, statusOptions, useAssigneeOptions, useLabelOptions } from './options'
import PriorityIcon from './priority-icon'
import { searchIssues } from './search-issues'
import StatusIcon from './status-icon'

const relationTypes = ['blocked-by', 'blocks', 'related', 'duplicate-of'] as const satisfies RelationType[]
type Page = IssuePage | (typeof relationTypes)[number]

export type IssueCommands = {
  // Which issues they act on, for the palette's top line.
  context?: ReactNode
  groups: CommandPaletteGroup[]
  pages: Record<string, CommandPalettePage>
}

// What the keys that open no step do to these issues.
export function runIssueKey(key: 'me' | 'id' | 'link' | 'branch', issues: Issue[]) {
  const me = getMe().id
  if (key === 'me') {
    const assigneeId = issues.every((issue) => issue.assigneeId === me) ? null : me
    issues.forEach((issue) => updateIssue(issue.number, { assigneeId }))
    return
  }
  const [issue] = issues
  if (!issue) return
  if (issues.length > 1) toast('Select one issue to copy it')
  else if (key === 'id') copy(issue.key, 'ID')
  else if (key === 'link') copy(issueUrl(issue), 'link')
  else copy(branchName(issue), 'branch name')
}

// A choice of one of a step's values, and the words that find it from the first page ("Change status to Done").
type Choice = { value: string; label: string; icon?: ReactNode; detail?: string; shortcut?: string; says: string; checked: boolean; pick: () => void }

// These issues and every issue below them: withSubIssues of each, in one pass however many there are.
function withAllBelow(all: Issue[], issues: Issue[]) {
  const children = new Map<number, Issue[]>()
  for (const issue of all) {
    if (issue.parentNumber === null) continue
    const beside = children.get(issue.parentNumber)
    if (beside) beside.push(issue)
    else children.set(issue.parentNumber, [issue])
  }
  const below = new Set(issues.map((issue) => issue.number))
  // A Set's loop also reaches what is added on the way.
  for (const number of below) children.get(number)?.forEach((child) => below.add(child.number))
  return below
}

// Everything ⌘K does to the issues with these numbers: one, or a selection all at once.
export function useIssueCommands(numbers: number[]): IssueCommands {
  const all = useIssues()
  const wanted = new Set(numbers)
  const issues = all.filter((issue) => wanted.has(issue.number))
  const projects = useProjects().filter((project) => !project.archived)
  const people = useAssigneeOptions()
  const labels = useLabelOptions()
  const newIssue = useNewIssue()
  const [first] = issues
  if (!first) return { groups: [], pages: {} }

  const one = issues.length === 1 ? first : undefined
  const me = getMe().id
  const change = (patch: Parameters<typeof updateIssue>[1]) => issues.forEach((issue) => updateIssue(issue.number, patch))
  const every = (test: (issue: Issue) => boolean) => issues.every(test)

  const choices: Record<Exclude<IssuePage, 'parent'>, Choice[]> = {
    status: statusOptions.map((option) => ({
      ...option,
      says: `Change status to ${option.label}`,
      checked: every((issue) => issue.status === option.value),
      pick: () => change({ status: option.value }),
    })),
    priority: priorityOptions.map((option) => ({
      ...option,
      says: `Change priority to ${option.label}`,
      checked: every((issue) => issue.priority === option.value),
      pick: () => change({ priority: option.value }),
    })),
    assignee: people.map((option) => {
      const assigneeId = option.value === UNASSIGNED ? null : option.value
      return {
        ...option,
        says: assigneeId ? `Assign to ${option.label}` : 'Unassign',
        checked: every((issue) => issue.assigneeId === assigneeId),
        pick: () => change({ assigneeId }),
      }
    }),
    labels: labels.map((option) => {
      const checked = every((issue) => issue.labels.includes(option.value))
      return {
        ...option,
        says: `${checked ? 'Remove' : 'Add'} label ${option.label}`,
        checked,
        pick: () =>
          issues.forEach((issue) =>
            updateIssue(issue.number, {
              labels: checked ? issue.labels.filter((name) => name !== option.value) : [...new Set([...issue.labels, option.value])],
            }),
          ),
      }
    }),
    due: [
      ...presets.map(({ label, days }) => {
        const day = fromToday(days)
        return {
          value: day,
          label,
          detail: dayLabel(day),
          icon: <CalendarIcon />,
          says: `Due ${label.toLowerCase()}`,
          checked: every((issue) => issue.dueDate === day),
          pick: () => change({ dueDate: day }),
        }
      }),
      ...(issues.some((issue) => issue.dueDate !== null)
        ? [
            {
              value: 'none',
              label: 'Remove due date',
              icon: <XMarkIcon />,
              says: 'Remove due date',
              checked: false,
              pick: () => change({ dueDate: null }),
            },
          ]
        : []),
    ],
    project: projects.map((project) => ({
      ...projectOption(project),
      value: String(project.id),
      says: `Move to ${project.name}`,
      checked: every((issue) => issue.projectId === project.id),
      pick: () => change({ projectId: project.id }),
    })),
  }

  const step = (page: keyof typeof choices, title: string): CommandPalettePage => ({
    title,
    groups: [
      {
        label: title,
        items: choices[page].map(({ value, label, icon, detail, shortcut, checked, pick }) => ({
          value: `${page}:${value}`,
          label,
          icon,
          detail,
          digit: shortcut,
          checked,
          keepOpen: page === 'labels',
          onSelect: pick,
        })),
      },
    ],
  })
  // Picks another issue: the latest ones until something is typed.
  const issueStep = (title: string, leaveOut: Set<number>, before: CommandPaletteItem[], pick: (issue: Issue) => void): CommandPalettePage => ({
    title,
    groups: before.length ? [{ label: title, items: before }] : [],
    emptyText: 'No issues match',
    search: (query) => {
      const open = all.filter((issue) => !leaveOut.has(issue.number))
      const found = query.trim() ? searchIssues(open, query) : open.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 8)
      return [
        {
          label: query.trim() ? 'Matching issues' : 'Latest issues',
          items: found.map((issue) => ({
            value: `issue:${issue.number}`,
            prefix: issue.key,
            label: issue.title,
            icon: <StatusIcon status={issue.status} />,
            onSelect: () => pick(issue),
          })),
        },
      ].filter((group) => group.items.length)
    },
  })

  const pages: Partial<Record<Page, CommandPalettePage>> = {
    status: step('status', 'Change status'),
    priority: step('priority', 'Change priority'),
    assignee: step('assignee', 'Assign to'),
    labels: {
      ...step('labels', 'Change labels'),
      search: (query) => {
        const name = query.trim()
        if (!name || labels.some((label) => label.label.toLowerCase() === name.toLowerCase())) return []
        const create = () =>
          createLabel(name).then(
            (label) => issues.forEach((issue) => updateIssue(issue.number, { labels: [...issue.labels, label.name] })),
            (error: Error) => toast(`Couldn’t create ${name}`, { description: error.message }),
          )
        return [{ label: 'New label', items: [{ value: 'create-label', label: `Create “${name}”`, icon: <PlusIcon />, onSelect: create }] }]
      },
    },
    due: {
      ...step('due', 'Change due date'),
      emptyText: 'Type a date like 2027-01-31',
      search: (query) => {
        const typed = /^\d{4}-\d{2}-\d{2}$/.test(query.trim()) && !Number.isNaN(Date.parse(query.trim())) ? typedDay(query.trim()) : null
        if (!typed) return []
        return [
          {
            label: 'Date',
            items: [{ value: 'typed-day', label: `Due ${dayLabel(typed)}`, icon: <CalendarIcon />, onSelect: () => change({ dueDate: typed }) }],
          },
        ]
      },
    },
    project: step('project', 'Move to project'),
    // An issue can't sit under itself or anything below it.
    parent: issueStep(
      'Set parent issue',
      withAllBelow(all, issues),
      issues.some((issue) => issue.parentNumber !== null)
        ? [{ value: 'no-parent', label: 'No parent issue', icon: <MinusCircleIcon />, onSelect: () => change({ parentNumber: null }) }]
        : [],
      (parent) => change({ parentNumber: parent.number }),
    ),
    ...(one &&
      Object.fromEntries(
        relationTypes.map((type) => [
          type,
          issueStep(relationLabels[type], new Set([one.number, ...one.relations.map((relation) => relation.number)]), [], (other) =>
            setRelation(one.number, other.number, type),
          ),
        ]),
      )),
  }

  const run = (key: Parameters<typeof runIssueKey>[0]) => () => runIssueKey(key, issues)

  const keyed = (key: IssueKey, icon: ReactNode, item: Partial<CommandPaletteItem> = {}): CommandPaletteItem => ({
    value: `issue-${key}`,
    label: issueKeys[key].label,
    icon,
    keys: keyLabels(issueKeys[key].keys),
    ...item,
  })
  const clipboard = <ClipboardIcon />
  const items: CommandPaletteItem[] = [
    keyed('status', <StatusIcon status={first.status} />, { page: 'status' }),
    keyed('priority', <PriorityIcon priority={first.priority} />, { page: 'priority' }),
    keyed('assignee', <UserCircleIcon />, { page: 'assignee' }),
    keyed('me', <UserIcon />, { label: every((issue) => issue.assigneeId === me) ? 'Unassign me' : issueKeys.me.label, onSelect: run('me') }),
    keyed('labels', <TagIcon />, { page: 'labels', keywords: ['add label', 'remove label'] }),
    keyed('due', <CalendarIcon />, { page: 'due', keywords: ['deadline'] }),
    ...(projects.length > 1 ? [keyed('project', <FolderIcon />, { page: 'project' })] : []),
    { value: 'issue-parent', label: 'Set parent issue', icon: <ArrowTurnLeftUpIcon />, page: 'parent' },
    ...(one
      ? [
          {
            value: 'issue-sub-issue',
            label: 'Add sub-issue',
            icon: <PlusIcon />,
            onSelect: () => newIssue({ parentNumber: one.number, projectId: one.projectId }),
          },
          ...relationTypes.map((type) => ({
            value: `issue-${type}`,
            label: `Mark as ${relationLabels[type].toLowerCase()}…`,
            keywords: ['relation'],
            icon: <LinkIcon />,
            page: type,
          })),
          keyed('id', clipboard, { onSelect: run('id') }),
          { value: 'issue-title', label: 'Copy title', icon: clipboard, onSelect: () => copy(one.title, 'title') },
          keyed('link', clipboard, { onSelect: run('link') }),
          keyed('branch', clipboard, { onSelect: run('branch') }),
        ]
      : []),
  ]
  // The steps' own values, found from the first page by typing: "done", or a label's name.
  const values = Object.entries(choices)
    .filter(([page]) => page !== 'project' || projects.length > 1)
    .flatMap(([page, list]) =>
      list
        .filter((choice) => page === 'labels' || !choice.checked)
        .map(({ value, says, label, icon, pick }) => ({
          value: `set-${page}:${value}`,
          label: says,
          keywords: [label],
          icon,
          onSearch: true,
          onSelect: pick,
        })),
    )

  return {
    context: one ? (
      <>
        <span className="mr-2 shrink-0 tabular-nums">{one.key}</span>
        <span className="truncate">{one.title}</span>
      </>
    ) : (
      `${issues.length} issues selected`
    ),
    groups: [{ label: one ? 'This issue' : 'Selected issues', items: [...items, ...values] }],
    pages: pages as Record<string, CommandPalettePage>,
  }
}
