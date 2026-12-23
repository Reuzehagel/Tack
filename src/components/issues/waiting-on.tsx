import { QuestionMarkCircleIcon } from '@heroicons/react/16/solid'
import { Link } from '@tanstack/react-router'
import { useMemo } from 'react'
import { cn } from '@/design-system/cn'
import Button from '@/design-system/components/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/design-system/components/hover-card'
import { markdownText } from '@/design-system/markdown'
import { usePeople } from '@/data/issues'
import { type Question, useOpenQuestions, waitingOn, withoutAddress } from '@/data/questions'

// An issue's open blocking questions, oldest first; empty while it waits on no one.
function useWaitingOn(issue: number) {
  const questions = useOpenQuestions()
  return useMemo(() => waitingOn(questions, issue), [questions, issue])
}

// Who an issue waits on: "Nick", or "Nick and Ada", the first names of everyone asked, each once.
function useWaitingNames(questions: Question[]) {
  const people = usePeople()
  const names = [...new Set(questions.map((question) => question.askedOf))].map(
    (id) => people.find((person) => person.id === id)?.name.split(' ')[0] ?? 'someone',
  )
  return new Intl.ListFormat('en').format(names)
}

// A question's text on one line, without the "@Name" of the person asked that it opens with.
function usePreview() {
  const people = usePeople()
  return (question: Question) => withoutAddress(markdownText(question.body), people.find((person) => person.id === question.askedOf)?.name ?? '')
}

const icon = <QuestionMarkCircleIcon aria-hidden="true" className="text-fg-warning" />

// A list row's or board card's marker: the icon and who it waits on, opening the oldest question; the hover card lists
// each question. Nothing while the issue waits on no one. A narrow list shows only the icon, so the title keeps its room.
// words also shows "Waiting on" in a wide one (the Reviews page).
export function WaitingOnChip({ issue, words = false }: { issue: number; words?: boolean }) {
  const questions = useWaitingOn(issue)
  const names = useWaitingNames(questions)
  const preview = usePreview()
  const [first] = questions
  if (!first) return null
  return (
    <HoverCard>
      {/* Above the row's stretched link, so the pointer and Tab reach it. */}
      <HoverCardTrigger
        render={
          <Button
            variant="tag"
            size="xs"
            data-signal
            className="relative z-10"
            render={<Link to="/issues/$key" params={{ key: first.key }} hash={`comment-${first.id}`} />}
          />
        }
      >
        {icon}
        <span className={cn('truncate', words ? 'max-w-48 @max-2xl:sr-only' : 'max-w-24 @max-4xl:sr-only')}>
          <span className={words ? '@max-4xl:sr-only' : 'sr-only'}>Waiting on </span>
          {names}
        </span>
      </HoverCardTrigger>
      <HoverCardContent className="flex flex-col gap-2">
        <span className="text-sm text-fg-muted">Waiting on {names}</span>
        {questions.map((question) => (
          <Link
            key={question.id}
            to="/issues/$key"
            params={{ key: question.key }}
            hash={`comment-${question.id}`}
            className="line-clamp-3 text-pretty decoration-fg-subtle underline-offset-2 hover:underline"
          >
            {preview(question)}
          </Link>
        ))}
      </HoverCardContent>
    </HoverCard>
  )
}

// One line on the issue page, under its title and under an open pull request: who it waits on and the oldest
// question's first line, jumping to it in the feed. Nothing while the issue waits on no one.
export function WaitingOnLine({ issue, className }: { issue: number; className?: string }) {
  const questions = useWaitingOn(issue)
  const names = useWaitingNames(questions)
  const preview = usePreview()
  const [first] = questions
  if (!first) return null
  return (
    <a
      href={`#comment-${first.id}`}
      className={cn('flex min-w-0 items-center gap-2 text-sm text-fg-muted hover:text-fg [&>svg]:size-4 [&>svg]:shrink-0', className)}
    >
      {icon}
      {/* Long names leave the question some room, and shorten rather than run past the line. */}
      <span className="max-w-3/5 shrink-0 truncate text-fg">Waiting on {names}</span>
      <span className="truncate">{preview(first)}</span>
    </a>
  )
}
