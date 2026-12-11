import type { ReactNode } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { timeAgo } from '@/design-system/time-ago'
import { type Change, type Name, fullDate, labelDiff } from './event-text'
import { priorityLabels, statusLabels } from './options'

// How the activity feed and the Inbox say what happened on an issue.

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// The full date shows on hover, in the app's own tooltip.
export const Time = ({ iso }: { iso: string }) => (
  <Tooltip>
    <TooltipTrigger render={<time dateTime={iso} />}>{timeAgo(iso)}</TooltipTrigger>
    <TooltipContent>{fullDate.format(new Date(iso))}</TooltipContent>
  </Tooltip>
)

export const Value =({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>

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
      if (event.from === 'none') return <>set priority to <Value>{priorityLabels[event.to]}</Value></>
      if (event.to === 'none') return <>removed priority <Value>{priorityLabels[event.from]}</Value></>
      return (
        <>
          changed priority from <Value>{priorityLabels[event.from]}</Value> to <Value>{priorityLabels[event.to]}</Value>
        </>
      )
    case 'assignee':
      if (!event.to) return <>unassigned <Value>{name(event.from)}</Value></>
      if (!event.from) return <>assigned the issue to <Value>{name(event.to)}</Value></>
      return (
        <>
          reassigned the issue from <Value>{name(event.from)}</Value> to <Value>{name(event.to)}</Value>
        </>
      )
    case 'labels': {
      const { added, removed } = labelDiff(event)
      const word = (labels: string[]) => (labels.length === 1 ? 'label' : 'labels')
      if (added.length && removed.length) return <>added {names(added)} and removed {names(removed)}</>
      if (added.length) return <>added {word(added)} {names(added)}</>
      if (removed.length) return <>removed {word(removed)} {names(removed)}</>
      return null
    }
  }
}

// A comment's text with each person it mentions ("@" and their name) set off in the accent color.
export function CommentText({ body, mentions, name }: { body: string; mentions: string[]; name: Name }) {
  const mentioned = mentions.map((id) => `@${name(id)}`.toLowerCase())
  if (mentioned.length === 0) return body
  // Longest first, so "@Ada Lovelace" wins over an "@Ada"; the capture keeps the matches in split's result.
  const escaped = [...mentioned].sort((a, b) => b.length - a.length).map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return body
    .split(new RegExp(`(${escaped.join('|')})`, 'iu'))
    .map((part, index) => (index % 2 === 1 ? <span key={index} className="font-medium text-fg-accent">{part}</span> : part))
}
