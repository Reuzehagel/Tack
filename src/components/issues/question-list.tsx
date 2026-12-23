import { QuestionMarkCircleIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { useIssues, usePersonName } from '@/data/issues'
import { type Question, withoutAddress } from '@/data/questions'
import Badge from '@/design-system/components/badge'
import { markdownText } from '@/design-system/markdown'
import { focusBeside } from '@/design-system/page-focus'
import PersonAvatar from './person-avatar'
import QuestionOptions from './question-options'

// One open question: its issue's key and title, the question's first line, and its options, buttons that answer it for
// the person asked. Opening the row shows the issue at the question, where they can also answer in their own words:
// beside the Inbox, or on the Questions page (`everyone`) on its own page, with who was asked in place of the icon.
function QuestionRow({
  question,
  open: shown,
  name,
  everyone,
}: {
  question: Question
  open?: string
  name: (id: string) => string
  everyone: boolean
}) {
  // The issue as the list has it now; the question's own copy of its key and title is as old as the last load.
  const { key, title } = useIssues().find((issue) => issue.number === question.issueNumber) ?? question
  const open = key === shown
  const link = {
    params: { key },
    hash: `comment-${question.id}`,
    'aria-current': open ? ('page' as const) : undefined,
    className:
      'flex min-w-0 items-center gap-2 after:absolute after:inset-x-0 after:-inset-y-px after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring',
    children: (
      <>
        <span className="shrink-0 text-sm text-fg-muted tabular-nums">{key}</span>
        <span className="truncate font-medium text-fg">{title}</span>
        {question.blocking && !everyone && <Badge tone="warning">Blocking</Badge>}
      </>
    ),
  }
  return (
    <li
      data-question
      data-selected={open || undefined}
      className="group/row relative flex items-start gap-3 rounded-md py-2 ps-4 pe-2 transition-colors duration-100 ease-out hover:bg-hover data-selected:bg-selected"
    >
      {/* As tall as the two lines beside it, so the icon centers on them as an Inbox row's avatar does. */}
      <span className="flex h-9.5 w-8 shrink-0 items-center justify-center">
        {everyone ? <PersonAvatar id={question.askedOf} /> : <QuestionMarkCircleIcon aria-hidden="true" className="size-4 text-fg-muted" />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          {everyone ? <Link to="/issues/$key" {...link} /> : <Link to="/inbox/$key" search={true} {...link} />}
          <p className="truncate text-sm text-fg-muted">
            {everyone && <span className="text-fg">For {name(question.askedOf)} · </span>}
            {withoutAddress(markdownText(question.body), name(question.askedOf))}
          </p>
        </div>
        <div
          className="relative z-10"
          // Any button here answers, which takes the row away with the focus in it, and archives the issue's Inbox row.
          onClickCapture={(event) => {
            const row = event.currentTarget.closest('[data-question]')
            if (row && (event.target as Element).closest('button')) {
              focusBeside(row, `[data-question], [data-inbox-issue]:not([data-inbox-issue="${question.issueNumber}"])`)
            }
          }}
        >
          <QuestionOptions question={question} issue={question.issueNumber} id={question.id} asker={name(question.askedBy)} row />
        </div>
      </div>
    </li>
  )
}

// A group of open questions under a heading. The Inbox pins "Needs your answer": every open question asked of you, from
// the questions themselves rather than your notifications, so archiving or newer activity never hides one. open is the
// key of the issue showing. The Questions page lists everyone's (`everyone`).
export default function QuestionList({
  questions,
  open,
  heading: title = 'Needs your answer',
  everyone = false,
}: {
  questions: Question[]
  open?: string
  heading?: string
  everyone?: boolean
}) {
  const heading = useId()
  const name = usePersonName()
  return (
    <section aria-labelledby={heading} className="flex flex-col p-2 pb-0">
      <h2 id={heading} className="px-4 py-1 text-sm font-medium text-fg-muted">
        {title}
      </h2>
      <ul className="flex flex-col gap-0.5">
        {questions.map((question) => (
          <QuestionRow key={question.id} question={question} open={open} name={name} everyone={everyone} />
        ))}
      </ul>
    </section>
  )
}
