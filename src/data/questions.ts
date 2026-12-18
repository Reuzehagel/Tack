import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { reloadActivity } from './activity'
import { api } from './api'
import { reloadInbox } from './inbox'
import { getMe } from './session'

// A question's options, the asker's pick first.
export type QuestionOption = { label: string; reason: string }

// What a question comment carries in the feed: who asked whom, the options, whether the issue waits on it, the latest
// answer (a reply by the person asked; option null when in their own words), and whether it was withdrawn.
export type QuestionState = {
  askedBy: string
  askedOf: string
  options: QuestionOption[]
  blocking: boolean
  answer: { eventId: number; option: number | null; label: string | null; body: string; at: string } | null
  withdrawnAt: string | null
  withdrawnBy: string | null
}

// A question as GET /api/questions lists it: its comment's id and text, and its issue.
export type Question = QuestionState & { id: number; issueNumber: number; key: string; title: string; body: string; createdAt: string }

export type Answer = { option: number } | { body: string }

// The open questions asked of you, newest first: the Inbox's pinned group and part of the sidebar's count.
let mine: Question[] | undefined
const listeners = new Set<() => void>()
const set = (next: Question[]) => {
  mine = next
  listeners.forEach((listener) => listener())
}

async function load() {
  try {
    set(await api<Question[]>('/api/questions?askedOf=me'))
  } catch (error) {
    toast("Couldn't load your questions", { description: (error as Error).message })
  }
}

// Loaded every minute and on window focus while anything shows them, as the Inbox is.
let timer: number | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    load()
    window.addEventListener('focus', load)
    timer = window.setInterval(load, 60_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    window.removeEventListener('focus', load)
    window.clearInterval(timer)
  }
}

// undefined until the first load finishes.
export const useMyQuestions = () => useSyncExternalStore(subscribe, () => mine)

// Answers with an option or your own words, then reloads the issue's feed, your questions and your Inbox (answering
// archives the issue there). Resolves to whether the server saved it.
export async function answerQuestion(issue: number, id: number, answer: Answer) {
  if (mine) set(mine.filter((question) => question.id !== id))
  try {
    await api(`/api/issues/${issue}/questions/${id}/answer`, { method: 'POST', body: JSON.stringify(answer) })
    return true
  } catch (error) {
    toast("Couldn't answer", { description: (error as Error).message })
    return false
  } finally {
    await Promise.all([reloadActivity(issue), listeners.size > 0 && load(), reloadInbox()])
  }
}

export async function withdrawQuestion(issue: number, id: number) {
  try {
    await api(`/api/issues/${issue}/questions/${id}`, { method: 'DELETE' })
  } catch (error) {
    toast("Couldn't withdraw the question", { description: (error as Error).message })
  }
  await Promise.all([reloadActivity(issue), listeners.size > 0 && load()])
}

// May you answer it: you're the person asked and it wasn't withdrawn. Answering again replaces the answer.
export const canAnswer = (question: QuestionState) => question.askedOf === getMe().id && !question.withdrawnAt
