import { QuestionMarkCircleIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { usePeople } from '@/data/issues'
import type { Question } from '@/data/questions'
import Badge from '@/design-system/components/badge'
import { markdownText } from '@/design-system/markdown'
import QuestionOptions from './question-options'

// One open question asked of you: its issue's key and title, the question's first line, and its options as buttons
// that answer it. Opening the row shows the issue at the question, where you can also answer in your own words.
function QuestionRow({ question, open, name }: { question: Question; open: boolean; name: (id: string) => string }) {
  return (
    <li
      data-selected={open || undefined}
      className="group/row relative flex items-start gap-3 rounded-md py-2 ps-4 pe-2 transition-colors duration-100 ease-out hover:bg-hover data-selected:bg-selected"
    >
      {/* As tall as the two lines beside it, so the icon centers on them as an Inbox row's avatar does. */}
      <span className="flex h-9.5 w-8 shrink-0 items-center justify-center">
        <QuestionMarkCircleIcon aria-hidden="true" className="size-4 text-fg-muted" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link
            to="/inbox/$key"
            params={{ key: question.key }}
            search={true}
            hash={`comment-${question.id}`}
            aria-current={open ? 'page' : undefined}
            className="flex min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
          >
            <span className="shrink-0 text-sm text-fg-muted tabular-nums">{question.key}</span>
            <span className="truncate font-medium text-fg">{question.title}</span>
            {question.blocking && <Badge tone="warning">Blocking</Badge>}
          </Link>
          <p className="truncate text-sm text-fg-muted">{markdownText(question.body)}</p>
        </div>
        <div className="relative z-10">
          <QuestionOptions question={question} issue={question.issueNumber} id={question.id} asker={name(question.askedBy)} row />
        </div>
      </div>
    </li>
  )
}

// The Inbox's pinned group: every open question asked of you, from the questions themselves rather than your
// notifications, so archiving or newer activity never hides one. open is the key of the issue showing.
export default function QuestionList({ questions, open }: { questions: Question[]; open?: string }) {
  const heading = useId()
  const people = usePeople()
  const name = (id: string) => people.find((person) => person.id === id)?.name ?? 'Someone'
  return (
    <section aria-labelledby={heading} className="flex flex-col p-2 pb-0">
      <h2 id={heading} className="px-4 py-1 text-sm font-medium text-fg-muted">
        Needs your answer
      </h2>
      <ul className="flex flex-col gap-0.5">
        {questions.map((question) => (
          <QuestionRow key={question.id} question={question} open={question.key === open} name={name} />
        ))}
      </ul>
    </section>
  )
}
