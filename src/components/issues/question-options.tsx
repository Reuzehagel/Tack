import { PencilIcon } from '@heroicons/react/16/solid'
import { type ReactNode, useState } from 'react'
import type { QuestionState } from '@/data/activity'
import { answerQuestion, canAnswer } from '@/data/questions'
import ChoiceList from '@/design-system/components/choice-list'

const OWN = 'own'

// A question's options as lettered choices, the asker's pick marked. For the person asked one click on an option
// answers it, and with onWriteOwn a last row answers in their own words; everyone else reads them as text. In an
// Inbox row (`row`) they line up as pills with the reason in a tooltip.
export default function QuestionOptions({
  question,
  issue,
  id,
  asker,
  answered,
  onWriteOwn,
  row = false,
}: {
  question: QuestionState
  issue: number
  id: number
  asker: string
  // Shown under the chosen option, like who answered and when.
  answered?: ReactNode
  onWriteOwn?: () => void
  row?: boolean
}) {
  const [answering, setAnswering] = useState(false)
  const answerable = canAnswer(question)
  const choose = async (value: string) => {
    if (value === OWN) return onWriteOwn?.()
    if (answering) return
    setAnswering(true)
    await answerQuestion(issue, id, { option: Number(value) })
    setAnswering(false)
  }
  const items = question.options.map((option, index) => ({ value: String(index), label: option.label, description: option.reason }))
  return (
    <ChoiceList
      label="Options"
      layout={row ? 'pills' : 'rows'}
      items={answerable && onWriteOwn ? [...items, { value: OWN, label: 'Write your own…', marker: <PencilIcon aria-hidden="true" /> }] : items}
      value={question.answer?.option == null ? null : String(question.answer.option)}
      suggested="0"
      suggestedNote={`${asker}'s pick`}
      chosenNote={answered}
      onChoose={answerable ? choose : undefined}
    />
  )
}
