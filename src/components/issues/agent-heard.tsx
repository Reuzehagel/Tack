import { cn } from '@/design-system/cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import type { Issue } from '@/data/issues'
import { heardText } from './agent-heard-text'
import { fullDate } from './event-text'

// When an in-progress issue's agent was last heard from: its last call naming the issue, its own last event on it or
// the last commit pushed for it. Nothing for any other issue.
export function AgentHeard({ issue, className }: { issue: Pick<Issue, 'heardAt'>; className?: string }) {
  const heard = heardText(issue.heardAt)
  if (!heard) return null
  return (
    <Tooltip type="label">
      <TooltipTrigger
        render={<time dateTime={issue.heardAt!} className={cn('shrink-0 text-sm', heard.quiet ? 'text-fg-muted' : 'text-fg', className)} />}
      >
        {heard.text}
      </TooltipTrigger>
      <TooltipContent>Last heard from {fullDate.format(new Date(issue.heardAt!))}</TooltipContent>
    </Tooltip>
  )
}
