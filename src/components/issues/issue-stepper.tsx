import { ArrowDownIcon, ArrowUpIcon } from '@heroicons/react/16/solid'
import { useNavigate } from '@tanstack/react-router'
import Button from '@/design-system/components/button'
import { useShortcut } from '@/design-system/shortcuts'
import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@/design-system/components/tooltip'
import { issueKey, useIssues } from '@/data/issues'
import { getListOrder, useView } from '@/data/view'
import { ordered, visible } from './list-view'

// within steps through another list instead, like the Inbox, opening each with its own open.
export type StepWithin = { order: number[]; open: (number: number) => void }

// "2 / 38" with buttons to the issue above and below it in the list it was opened from (K and J).
// Opened from a link, it steps through all issues as filtered and ordered, without grouping.
export default function IssueStepper({ number, within }: { number: number; within?: StepWithin }) {
  const navigate = useNavigate()
  const view = useView()
  const issues = useIssues()
  const known = new Set(issues.map((issue) => issue.number))
  const remembered = getListOrder().filter((n) => known.has(n))
  const order =
    within?.order ?? (remembered.includes(number) ? remembered : ordered(visible(issues, view), view.ordering).map((issue) => issue.number))
  const index = order.indexOf(number)

  const go = (offset: number) => {
    const next = order[index + offset]
    if (index === -1 || next === undefined) return
    if (within) within.open(next)
    else navigate({ to: '/issues/$key', params: { key: issueKey(next) } })
  }
  useShortcut('k', () => go(-1))
  useShortcut('j', () => go(1))

  if (index === -1) return null

  return (
    <div className="flex items-center gap-1">
      <span className="mr-1 text-sm text-fg-muted tabular-nums">
        {index + 1} / {order.length}
      </span>
      <Tooltip shortcut="j">
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="sm"
              aria-label="Next issue"
              disabled={index === order.length - 1}
              focusableWhenDisabled
              onClick={() => go(1)}
            />
          }
        >
          <ArrowDownIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>
          Next issue
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
      <Tooltip shortcut="k">
        <TooltipTrigger
          render={
            <Button variant="ghost" size="sm" aria-label="Previous issue" disabled={index === 0} focusableWhenDisabled onClick={() => go(-1)} />
          }
        >
          <ArrowUpIcon aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent>
          Previous issue
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
