import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { documentColors } from '../../worker/document-input'
import { type Part, type SentPart, heldParts, mergeParts, partsHeader } from '../../worker/issue-parts'
import type { Saved } from '@/design-system/text-sync'
import { TextChanged, api, startedFrom } from './api'
import { onChange } from './live'
import { plainWords } from './plain-words'
import { createListeners, polling, whileShown } from './store'

export type DocumentColor = (typeof documentColors)[number]

export type Document = {
  id: number
  title: string
  content: string
  // A name from src/components/documents/document-icons.ts; null (or a name it doesn't know) is the plain page.
  icon: string | null
  // null is gray.
  color: DocumentColor | null
  authorId: string
  // Null when no editor was recorded (the seeded sample documents); count the author then.
  lastEditedBy: string | null
  createdAt: string
  updatedAt: string
}

export type DocumentFields = Pick<Document, 'title' | 'content' | 'icon' | 'color'>

// The store: a copy of the server's documents, newest edit first, loaded on first use.
type State = { status: 'loading' | 'ready' | 'error'; documents: Document[] }

let state: State = { status: 'loading', documents: [] }
let loading: Promise<void> | undefined
const listeners = createListeners()

const commit = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.notify()
}

const newestFirst = (documents: Document[]) => [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

// Counts local changes as they start and as the server answers them. A load that saw either happen may hold the copy
// from before and would undo it on screen, so once the documents have shown, it's dropped.
let changes = 0

// The documents as the server last sent them, in parts (worker/document-parts.ts): a load sends back their versions and
// downloads only the parts that changed. A document changed here is a new object in the store, so the next load still puts
// the server's copy back, after a dropped one too.
let held: Part<Document>[] = []

const sameItems = (a: Document[], b: Document[]) => a.length === b.length && a.every((document, index) => document === b[index])

function load() {
  const seen = changes
  // A plain list comes from a Worker older than this page.
  loading ??= api<{ parts: SentPart<Document>[] } | Document[]>('/api/documents', { headers: { [partsHeader]: heldParts(held) } })
    .then((answer) => {
      held = Array.isArray(answer) ? [] : mergeParts(held, answer.parts)
      const documents = Array.isArray(answer) ? answer : newestFirst(held.flatMap((part) => part.issues))
      // Most loads find nothing new, and then nothing redraws.
      if (state.status === 'ready' && sameItems(state.documents, documents)) return
      if (seen === changes || state.status !== 'ready') commit({ status: 'ready', documents })
    })
    .catch((error: Error) => {
      commit({ status: 'error' })
      toast('Couldn’t load documents', { id: 'load-documents', description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

// Like the issues: while anything shows the documents, they load again on the server's push, and as its fallback
// every 15 seconds while the tab is visible and whenever the window comes back into focus.
const subscribe = whileShown(listeners, polling(load, { everyMs: 15_000, onlyVisible: true }), () =>
  onChange((topics) => topics.includes('documents') && load()),
)

const useStore = () => useSyncExternalStore(subscribe, () => state)

export const useDocuments = () => useStore().documents
export const useDocumentsStatus = () => useStore().status
export const useDocument = (id: number) => useDocuments().find((document) => document.id === id)

// Created on the server first, since the id comes from there.
export async function createDocument() {
  const document = await api<Document>('/api/documents', { method: 'POST', body: '{}' })
  changes++
  commit({ documents: [document, ...state.documents] })
  return document
}

// One document's changes go to the server one at a time, in order, so a slow save can't land after a newer one.
const queues = new Map<number, { tail: Promise<unknown>; waiting: number }>()

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
// Resolves to whether the server saved it.
export const updateDocument = async (id: number, patch: Partial<DocumentFields>) => (await change(id, patch)) === true

// Saves a title or content someone wrote starting from `base`. When it was changed meanwhile, it stays as that made it
// and this resolves to it, for the editor to merge with or ask about.
export const saveDocumentText = (id: number, field: 'title' | 'content', text: string, base: string) => change(id, { [field]: text }, { field, base })

function change(id: number, patch: Partial<DocumentFields>, from?: { field: 'title' | 'content'; base: string }): Promise<Saved> {
  changes++
  commit({ documents: state.documents.map((document) => (document.id === id ? { ...document, ...patch } : document)) })
  const queue = queues.get(id) ?? { tail: Promise.resolve(), waiting: 0 }
  queue.waiting++
  const run = queue.tail.then(async (): Promise<Saved> => {
    try {
      const saved = await api<Document>(`/api/documents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
        headers: from && startedFrom(from.field, from.base),
      }).finally(() => changes++)
      // An older answer would undo changes still on their way, so only the last one in line is shown.
      if (queue.waiting === 1) commit({ documents: newestFirst(state.documents.map((document) => (document.id === id ? saved : document))) })
      return true
    } catch (error) {
      if (from && error instanceof TextChanged) {
        const { current } = error
        if (queue.waiting === 1) {
          commit({ documents: state.documents.map((document) => (document.id === id ? { ...document, [from.field]: current } : document)) })
        }
        void load()
        return { current }
      }
      toast('Couldn’t save the document', { description: plainWords((error as Error).message) })
      // A load already on its way is dropped, since it may predate this answer: joining it would leave the refused edit up.
      await loading
      await load()
      return false
    } finally {
      queue.waiting--
    }
  })
  queue.tail = run
  queues.set(id, queue)
  return run
}

export async function deleteDocument(id: number) {
  await api<null>(`/api/documents/${id}`, { method: 'DELETE' })
  changes++
  commit({ documents: state.documents.filter((document) => document.id !== id) })
}
