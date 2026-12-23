import { Link } from '@tanstack/react-router'
import Avatar from '@/design-system/components/avatar'
import Button from '@/design-system/components/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/design-system/components/hover-card'
import { type Issue, useIssues, usePeople } from '@/data/issues'
import PriorityIcon from './priority-icon'
import StatusIcon from './status-icon'

// How many sub-issues are finished, as a pie inside a ring.
function Progress({ finished, total }: { finished: number; total: number }) {
  const around = 2 * Math.PI * 2
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="8"
        cy="8"
        r="2"
        stroke="currentColor"
        strokeWidth="4"
        strokeDasharray={`${(around * finished) / total} ${around}`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  )
}

// A parent row's sub-issues as a ring and finished/total, as in Linear. Hovering it lists them, each opening its issue;
// the chip itself opens the parent, whose page lists them under the description.
export default function SubIssueChip({ issue, finished, total }: { issue: Issue; finished: number; total: number }) {
  const subIssues = useIssues().filter((other) => other.parentNumber === issue.number)
  const people = usePeople()
  return (
    <HoverCard>
      {/* Above the row's stretched link, so the pointer and Tab reach it. */}
      <HoverCardTrigger
        render={
          <Button
            variant="outline"
            size="xs"
            className="relative z-10 @max-2xl:hidden"
            render={<Link to="/issues/$key" params={{ key: issue.key }} />}
          />
        }
      >
        <Progress finished={finished} total={total} />
        <span aria-hidden="true" className="tabular-nums">
          {finished}/{total}
        </span>
        <span className="sr-only">
          {finished} of {total} sub-issues finished
        </span>
      </HoverCardTrigger>
      <HoverCardContent align="end" className="flex w-96 flex-col">
        <span className="pb-1 text-sm text-fg-muted">Sub-issues</span>
        {/* As far into the card's padding below as at the sides, so the last row's hover sits as close to the edge. */}
        <ul className="-mx-1.5 -mb-1.5 flex flex-col">
          {subIssues.map((sub) => {
            const assignee = people.find((person) => person.id === sub.assigneeId)
            return (
              <li key={sub.number}>
                <Link
                  to="/issues/$key"
                  params={{ key: sub.key }}
                  className="flex h-8 min-w-0 items-center gap-2 rounded-md px-1.5 text-base text-fg transition-colors duration-100 ease-out hover:bg-hover"
                >
                  <StatusIcon status={sub.status} />
                  <span className="shrink-0 text-sm text-fg-muted tabular-nums">{sub.key}</span>
                  <span className="min-w-0 flex-1 truncate">{sub.title}</span>
                  <PriorityIcon priority={sub.priority} />
                  <span className="flex w-5 shrink-0 justify-center">
                    {assignee && <Avatar name={assignee.name} src={assignee.avatarUrl} agent={assignee.agent} size="sm" />}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </HoverCardContent>
    </HoverCard>
  )
}
