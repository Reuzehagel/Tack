import { CheckIcon } from '@heroicons/react/16/solid'
import { useState } from 'react'
import { type QuestionState, answerQuestion, canAnswer } from '@/data/questions'
import Badge from '@/design-system/components/badge'
import Button from '@/design-system/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/design-system/components/tooltip'
import { cn } from '@/design-system/cn'

// A question's options, the first marked Suggested. For the person asked each is a button that answers in one click;
// everyone else reads them as text. The chosen one shows pressed, or checked. In the feed each option has its reason
// beside it; in an Inbox row (`row`) they line up as buttons with the reason in a tooltip.
export default function QuestionOptions({ question, issue, id, row = false }: { question: QuestionState; issue: number; id: number; row?: boolean }) {
  const [answering, setAnswering] = useState(false)
  const answerable = canAnswer(question)
  const pick = async (option: number) => {
    setAnswering(true)
    await answerQuestion(issue, id, { option })
    setAnswering(false)
  }
  return (
    <ol aria-label="Options" className={cn('flex', row ? 'flex-wrap items-center gap-1.5' : 'flex-col gap-1.5')}>
      {question.options.map((option, index) => {
        const chosen = question.answer?.option === index
        const label = answerable ? (
          <Button size="sm" variant="secondary" aria-pressed={chosen} disabled={answering} onClick={() => pick(index)}>
            {chosen && <CheckIcon aria-hidden="true" />}
            <span>{option.label}</span>
          </Button>
        ) : (
          <span className="flex items-center gap-1 font-medium text-fg">
            {chosen && <CheckIcon aria-hidden="true" className="size-4 text-fg-success" />}
            {chosen && <span className="sr-only">Chosen:</span>}
            {option.label}
          </span>
        )
        return (
          <li key={option.label} className={cn('flex items-center gap-2', !row && 'flex-wrap gap-y-0.5')}>
            {row ? (
              <Tooltip>
                <TooltipTrigger render={label} />
                <TooltipContent>{option.reason}</TooltipContent>
              </Tooltip>
            ) : (
              label
            )}
            {index === 0 && <Badge tone="accent">Suggested</Badge>}
            {!row && <span className="text-sm text-pretty text-fg-muted">{option.reason}</span>}
          </li>
        )
      })}
    </ol>
  )
}
