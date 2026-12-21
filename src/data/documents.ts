import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import type { documentColors } from '../../worker/document-input'
import { api } from './api'
import { onChange } from './live'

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
const listeners = new Set<() => void>()

const commit = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

const newestFirst = (documents: Document[]) => [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

// Saves on their way. A copy read meanwhile may predate one and would undo it on screen, so it's dropped; the save's
// answer brings the server's copy.
let saving = 0

function load() {
  loading ??= api<Document[]>('/api/documents')
    .then((documents) => {
      if (saving === 0) commit({ status: 'ready', documents })
    })
    .catch((error: Error) => {
      commit({ status: 'error' })
      toast('Couldn’t load documents', { description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

// Loaded on first use, then again on the server's push while anything shows them.
let stopLive: (() => void) | undefined
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (state.status === 'loading') load()
  if (listeners.size === 1) stopLive = onChange((topics) => topics.includes('documents') && load())
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) stopLive?.()
  }
}

const useStore = () => useSyncExternalStore(subscribe, () => state)

export const useDocuments = () => useStore().documents
export const useDocumentsStatus = () => useStore().status
export const useDocument = (id: number) => useDocuments().find((document) => document.id === id)

// Created on the server first, since the id comes from there.
export async function createDocument() {
  const document = await api<Document>('/api/documents', { method: 'POST', body: '{}' })
  commit({ documents: [document, ...state.documents] })
  return document
}

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
// Resolves to whether the server saved it.
export async function updateDocument(id: number, patch: Partial<DocumentFields>) {
  commit({ documents: state.documents.map((document) => (document.id === id ? { ...document, ...patch } : document)) })
  saving++
  const saved = await api<Document>(`/api/documents/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
    .catch((error: Error) => error)
    .finally(() => saving--)
  if (saved instanceof Error) {
    toast('Couldn’t save the document', { description: saved.message })
    await load()
    return false
  }
  commit({ documents: newestFirst(state.documents.map((document) => (document.id === id ? saved : document))) })
  return true
}

export async function deleteDocument(id: number) {
  await api<null>(`/api/documents/${id}`, { method: 'DELETE' })
  commit({ documents: state.documents.filter((document) => document.id !== id) })
}
