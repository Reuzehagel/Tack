import { useSyncExternalStore } from 'react'
import { announce } from '@/design-system/announce'
import { toast } from '@/design-system/components/toast'
import { type QuestionState, reloadActivity } from './activity'
import { api } from './api'
import { reloadInbox } from './inbox'
import { onChange } from './live'
import { plainWords } from './plain-words'
import { getMe } from './session'
import { createListeners, polling, whileShown } from './store'

// A question as GET /api/questions lists it: its comment's id and text, and its issue.
export type Question = QuestionState & { id: number; issueNumber: number; key: string; title: string; body: string; createdAt: string }

export type Answer = { option: number } | { body: string }

// Every open question, newest first: the "Waiting on" markers, the merge gate and the Questions page. mine is the ones
// asked of you: the Inbox's pinned group and part of the sidebar's count.
let open: Question[] | undefined
let mine: Question[] | undefined
let failed = false
const listeners = createListeners()
const set = (next: Question[]) => {
  open = next
  failed = false
  mine = next.filter((question) => question.askedOf === getMe().id)
  listeners.notify()
}

async function load() {
  try {
    set(await api<Question[]>('/api/questions'))
  } catch (error) {
    toast('Couldn’t load the questions', { id: 'load-questions', description: (error as Error).message })
    failed = true
    listeners.notify()
  }
}

// Loaded on the server's push for any issue, and every minute and on window focus, while anything shows them, as the
// Inbox is.
const subscribe = whileShown(listeners, polling(load, { everyMs: 60_000, onlyVisible: false }), () =>
  onChange((topics) => topics.some((topic) => typeof topic === 'number' || topic === 'issues') && load()),
)

// undefined until the first load finishes.
export const useOpenQuestions = () => useSyncExternalStore(subscribe, () => open)
export const useMyQuestions = () => useSyncExternalStore(subscribe, () => mine)
// Whether loading failed with nothing loaded before to show instead.
export const useQuestionsFailed = () => useSyncExternalStore(subscribe, () => failed && !open)

// What an issue waits on: its open blocking questions, oldest first.
export const waitingOn = (questions: Question[] | undefined, issue: number) =>
  (questions ?? []).filter((question) => question.blocking && question.issueNumber === issue).reverse()

// Answers with an option or your own words, then reloads the issue's feed, your questions and your Inbox (answering
// archives the issue there). Resolves to whether the server saved it.
export async function answerQuestion(issue: number, id: number, answer: Answer) {
  if (open) set(open.filter((question) => question.id !== id))
  try {
    await api(`/api/issues/${issue}/questions/${id}/answer`, { method: 'POST', body: JSON.stringify(answer) })
    announce('Question answered')
    return true
  } catch (error) {
    toast('Couldn’t answer', { description: plainWords((error as Error).message) })
    return false
  } finally {
    await Promise.all([reloadActivity(issue), listeners.any() && load(), reloadInbox()])
  }
}

export async function withdrawQuestion(issue: number, id: number) {
  try {
    await api(`/api/issues/${issue}/questions/${id}`, { method: 'DELETE' })
  } catch (error) {
    toast('Couldn’t withdraw the question', { description: plainWords((error as Error).message) })
  }
  await Promise.all([reloadActivity(issue), listeners.any() && load()])
}

// Answering again replaces the answer.
export const canAnswer = (question: QuestionState) => question.askedOf === getMe().id && !question.withdrawnAt

// A question's text for a one-line preview, without the "@Name" of the person asked that it usually opens with.
export const withoutAddress = (text: string, name: string) =>
  text.startsWith(`@${name}`) ? text.slice(name.length + 1).replace(/^[,:]?\s*/, '') : text
