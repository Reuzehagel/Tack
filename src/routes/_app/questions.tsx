import { createFileRoute } from '@tanstack/react-router'
import { priorityOrder } from '@/components/issues/list-view'
import PageHeader from '@/components/issues/page-header'
import QuestionList from '@/components/issues/question-list'
import { statusOrder, useIssues } from '@/data/issues'
import { type Question, useOpenQuestions, useQuestionsFailed } from '@/data/questions'
import EmptyState from '@/design-system/components/empty-state'

// Every open question, everyone's, ordered by what it holds up.
export const Route = createFileRoute('/_app/questions')({ component: Questions })

function Questions() {
  const questions = useOpenQuestions()
  const failed = useQuestionsFailed()
  const issues = useIssues()
  // By the issue's stage (In Review first: an answer stands between it and a merge), then its priority, then oldest.
  const rank = (question: Question) => {
    const issue = issues.find((one) => one.number === question.issueNumber)
    return issue ? [statusOrder.indexOf(issue.status), priorityOrder.indexOf(issue.priority)] : [statusOrder.length, priorityOrder.length]
  }
  const ordered = [...(questions ?? [])].sort((a, b) => {
    const [ra, rb] = [rank(a), rank(b)]
    return ra[0]! - rb[0]! || ra[1]! - rb[1]! || a.createdAt.localeCompare(b.createdAt)
  })
  const blocking = ordered.filter((question) => question.blocking)
  const others = ordered.filter((question) => !question.blocking)

  return (
    <>
      <PageHeader title="Questions" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed && <EmptyState>Couldn’t load the questions. Reload to try again.</EmptyState>}
        {questions && !questions.length && <EmptyState>No open questions.</EmptyState>}
        {blocking.length > 0 && <QuestionList questions={blocking} heading="Blocking" everyone />}
        {others.length > 0 && <QuestionList questions={others} heading="Not blocking" everyone />}
      </div>
    </>
  )
}
