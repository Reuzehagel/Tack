import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import { type RelationType, issueKey, useProjects } from '@/data/issues'
import { dayLabel } from '@/design-system/day'
import { type Change, type Name, fullDate, labelDiff } from './event-text'
import { priorityLabels, statusLabels } from './options'

// How the activity feed and the Inbox say what happened on an issue.

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// "marked this as blocked by TCK-5".
const relationPhrases: Record<RelationType, string> = {
  blocks: 'blocking',
  'blocked-by': 'blocked by',
  related: 'related to',
  'duplicate-of': 'a duplicate of',
  'duplicated-by': 'duplicated by',
}

// The full date shows on hover, in the app's own tooltip. A <time> takes no name from its text, so the tooltip names it.
export const Time = ({ iso }: { iso: string }) => (
  <Tooltip type="label">
    <TooltipTrigger render={<time dateTime={iso} />}>{timeAgo(iso)}</TooltipTrigger>
    <TooltipContent>{fullDate.format(new Date(iso))}</TooltipContent>
  </Tooltip>
)

export const Value = ({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>

// A project's current name; a deleted one had no issues left, but its moves stay in their activity.
function ProjectName({ id }: { id: number }) {
  const project = useProjects().find((one) => one.id === id)
  return project ? <Value>{project.name}</Value> : 'a deleted project'
}

// "Bug, Design and Docs", with each name emphasized.
const names = (items: string[]) =>
  list.formatToParts(items).map((part, index) => (part.type === 'element' ? <Value key={index}>{part.value}</Value> : part.value))

// What a change did, said after the name of who did it. null when it changed nothing worth saying.
export function ChangeText({ event, name }: { event: Change; name: Name }): ReactNode {
  switch (event.kind) {
    case 'created':
      return 'created the issue'
    case 'status':
      return (
        <>
          changed status from <Value>{statusLabels[event.from]}</Value> to <Value>{statusLabels[event.to]}</Value>
        </>
      )
    case 'priority':
      if (event.from === 'none')
        return (
          <>
            set priority to <Value>{priorityLabels[event.to]}</Value>
          </>
        )
      if (event.to === 'none')
        return (
          <>
            removed priority <Value>{priorityLabels[event.from]}</Value>
          </>
        )
      return (
        <>
          changed priority from <Value>{priorityLabels[event.from]}</Value> to <Value>{priorityLabels[event.to]}</Value>
        </>
      )
    case 'assignee':
      if (!event.to)
        return (
          <>
            unassigned <Value>{name(event.from)}</Value>
          </>
        )
      if (!event.from)
        return (
          <>
            assigned the issue to <Value>{name(event.to)}</Value>
          </>
        )
      return (
        <>
          reassigned the issue from <Value>{name(event.from)}</Value> to <Value>{name(event.to)}</Value>
        </>
      )
    case 'labels': {
      const { added, removed } = labelDiff(event)
      const word = (labels: string[]) => (labels.length === 1 ? 'label' : 'labels')
      if (added.length && removed.length)
        return (
          <>
            added {names(added)} and removed {names(removed)}
          </>
        )
      if (added.length)
        return (
          <>
            added {word(added)} {names(added)}
          </>
        )
      if (removed.length)
        return (
          <>
            removed {word(removed)} {names(removed)}
          </>
        )
      return null
    }
    case 'parent': {
      const key = (number: number) => <Value>{issueKey(number)}</Value>
      if (event.to === null) return event.from === null ? null : <>removed the parent issue {key(event.from)}</>
      if (event.from === null) return <>made this a sub-issue of {key(event.to)}</>
      return (
        <>
          moved this from {key(event.from)} to {key(event.to)}
        </>
      )
    }
    case 'relation': {
      const relation = event.to ?? event.from
      if (!relation) return null
      return (
        <>
          {event.to ? 'marked' : 'unmarked'} this as {relationPhrases[relation.type]} <Value>{issueKey(relation.number)}</Value>
        </>
      )
    }
    case 'due-date': {
      const day = (value: string) => <Value>{dayLabel(value)}</Value>
      if (event.to === null) return event.from === null ? null : <>removed the due date {day(event.from)}</>
      if (event.from === null) return <>set the due date to {day(event.to)}</>
      return (
        <>
          changed the due date from {day(event.from)} to {day(event.to)}
        </>
      )
    }
    case 'project':
      return (
        <>
          moved this from <ProjectName id={event.from} /> to <ProjectName id={event.to} />
        </>
      )
    // Recorded with no user, so it reads on its own.
    case 'due':
      return (
        <>
          Due date reached: <Value>{dayLabel(event.to)}</Value>
        </>
      )
    case 'pr-merged':
      return (
        <>
          GitHub moved this from <Value>{statusLabels[event.from]}</Value> to <Value>Done</Value> when pull request <Value>#{event.to.number}</Value>{' '}
          merged
        </>
      )
    case 'pr-moved':
      return (
        <>
          GitHub moved this from <Value>{statusLabels[event.from]}</Value> to <Value>{statusLabels[event.to.status]}</Value> for pull request{' '}
          <Value>#{event.to.number}</Value>
        </>
      )
    case 'pr-linked':
      return (
        <>
          Pull request <Value>#{event.to.number}</Value> {event.to.title} {event.to.fixes ? 'fixes' : 'mentions'} this
        </>
      )
    case 'pr-closed':
      return (
        <>
          Pull request <Value>#{event.to.number}</Value> was closed without merging
        </>
      )
    case 'pr-review':
      return (
        <>
          <Value>{event.to.reviewer}</Value> {event.to.state === 'approved' ? 'approved' : 'requested changes on'} pull request{' '}
          <Value>#{event.to.number}</Value>
        </>
      )
    case 'pr-checks':
      return (
        <>
          Checks {event.to.checks === 'failing' ? 'failed' : 'passed'} on pull request <Value>#{event.to.number}</Value>
        </>
      )
  }
}
