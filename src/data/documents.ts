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

// Counts local changes as they start and as the server answers them. A load that saw either happen may hold the copy
// from before and would undo it on screen, so once the documents have shown, it's dropped.
let changes = 0

function load() {
  const seen = changes
  loading ??= api<Document[]>('/api/documents')
    .then((documents) => {
      if (seen === changes || state.status !== 'ready') commit({ status: 'ready', documents })
    })
    .catch((error: Error) => {
      commit({ status: 'error' })
      toast('Couldn’t load documents', { description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

// Like the issues: while anything shows the documents, they load again on the server's push, and as its fallback
// every 15 seconds while the tab is visible and whenever the window comes back into focus.
let timer: number | undefined
let stopLive: (() => void) | undefined
const tick = () => document.visibilityState === 'visible' && load()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (listeners.size === 1) {
    load()
    window.addEventListener('focus', load)
    timer = window.setInterval(tick, 15_000)
    stopLive = onChange((topics) => topics.includes('documents') && load())
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    window.removeEventListener('focus', load)
    window.clearInterval(timer)
    stopLive?.()
  }
}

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

// Shows the change at once; if the server rejects it, says so and reloads the server's copy.
// Resolves to whether the server saved it.
export async function updateDocument(id: number, patch: Partial<DocumentFields>) {
  changes++
  commit({ documents: state.documents.map((document) => (document.id === id ? { ...document, ...patch } : document)) })
  try {
    const saved = await api<Document>(`/api/documents/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }).finally(() => changes++)
    commit({ documents: newestFirst(state.documents.map((document) => (document.id === id ? saved : document))) })
    return true
  } catch (error) {
    toast('Couldn’t save the document', { description: (error as Error).message })
    await load()
    return false
  }
}

export async function deleteDocument(id: number) {
  await api<null>(`/api/documents/${id}`, { method: 'DELETE' })
  changes++
  commit({ documents: state.documents.filter((document) => document.id !== id) })
}
