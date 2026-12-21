import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { reloadActivity } from './activity'
import { api } from './api'
import { reloadInbox } from './inbox'
import { onChange } from './live'
import { getMe } from './session'

// A question's options, the asker's pick first.
export type QuestionOption = { label: string; reason: string }

// What a question comment carries in the feed: who asked whom, the options, whether the issue waits on it, the latest
// answer (a reply by the person asked, or by the asker relaying what they said in a chat; option null when in their own
// words), and whether it was withdrawn.
export type QuestionState = {
  askedBy: string
  askedOf: string
  options: QuestionOption[]
  blocking: boolean
  answer: { eventId: number; option: number | null; label: string | null; body: string; at: string; relayedBy: string | null } | null
  withdrawnAt: string | null
  withdrawnBy: string | null
}

// A question as GET /api/questions lists it: its comment's id and text, and its issue.
export type Question = QuestionState & { id: number; issueNumber: number; key: string; title: string; body: string; createdAt: string }

export type Answer = { option: number } | { body: string }

// Every open question, newest first: the "Waiting on" markers, the merge gate and the Questions page. mine is the ones
// asked of you: the Inbox's pinned group and part of the sidebar's count.
let open: Question[] | undefined
let mine: Question[] | undefined
const listeners = new Set<() => void>()
const set = (next: Question[]) => {
  open = next
  mine = next.filter((question) => question.askedOf === getMe().id)
  listeners.forEach((listener) => listener())
}

async function load() {
  try {
    set(await api<Question[]>('/api/questions'))
  } catch (error) {
    toast('Couldn’t load the questions', { description: (error as Error).message })
  }
}

// Loaded on the server's push for any issue, and every minute and on window focus, while anything shows them, as the
// Inbox is.
let timer: number | undefined
let stopLive: (() => void) | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    load()
    window.addEventListener('focus', load)
    timer = window.setInterval(load, 60_000)
    stopLive = onChange((topics) => topics.some((topic) => typeof topic === 'number' || topic === 'issues') && load())
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    window.removeEventListener('focus', load)
    window.clearInterval(timer)
    stopLive?.()
  }
}

// undefined until the first load finishes.
export const useOpenQuestions = () => useSyncExternalStore(subscribe, () => open)
export const useMyQuestions = () => useSyncExternalStore(subscribe, () => mine)

// What an issue waits on: its open blocking questions, oldest first.
export const waitingOn = (questions: Question[] | undefined, issue: number) =>
  (questions ?? []).filter((question) => question.blocking && question.issueNumber === issue).reverse()

// Answers with an option or your own words, then reloads the issue's feed, your questions and your Inbox (answering
// archives the issue there). Resolves to whether the server saved it.
export async function answerQuestion(issue: number, id: number, answer: Answer) {
  if (open) set(open.filter((question) => question.id !== id))
  try {
    await api(`/api/issues/${issue}/questions/${id}/answer`, { method: 'POST', body: JSON.stringify(answer) })
    return true
  } catch (error) {
    toast('Couldn’t answer', { description: (error as Error).message })
    return false
  } finally {
    await Promise.all([reloadActivity(issue), listeners.size > 0 && load(), reloadInbox()])
  }
}

export async function withdrawQuestion(issue: number, id: number) {
  try {
    await api(`/api/issues/${issue}/questions/${id}`, { method: 'DELETE' })
  } catch (error) {
    toast('Couldn’t withdraw the question', { description: (error as Error).message })
  }
  await Promise.all([reloadActivity(issue), listeners.size > 0 && load()])
}

// May you answer it: you're the person asked and it wasn't withdrawn. Answering again replaces the answer.
export const canAnswer = (question: QuestionState) => question.askedOf === getMe().id && !question.withdrawnAt

// A question's text for a one-line preview, without the "@Name" of the person asked that it usually opens with.
export const withoutAddress = (text: string, name: string) =>
  text.startsWith(`@${name}`) ? text.slice(name.length + 1).replace(/^[,:]?\s*/, '') : text
