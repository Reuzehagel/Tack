import { useSyncExternalStore } from 'react'
import { toast } from '@/design-system/components/toast'
import { api } from './api'

// Mirrors documentColors in worker/document-input.ts and the CHECK in migrations/0005_document_icon_and_editor.sql.
export type DocumentColor = 'blue' | 'purple' | 'green' | 'orange' | 'red'

export type Document = {
  id: number
  title: string
  content: string
  // A name from src/components/documents/document-icons.tsx; null (or a name it doesn't know) is the plain page.
  icon: string | null
  // null is gray.
  color: DocumentColor | null
  authorId: string
  // Null on documents saved before anyone was recorded; count the author then.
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

function load() {
  loading ??= api<Document[]>('/api/documents')
    .then((documents) => commit({ status: 'ready', documents }))
    .catch((error: Error) => {
      commit({ status: 'error' })
      toast("Couldn't load documents", { description: error.message })
    })
    .finally(() => (loading = undefined))
  return loading
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  if (state.status === 'loading') load()
  return () => listeners.delete(listener)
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
  try {
    const saved = await api<Document>(`/api/documents/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })
    commit({ documents: newestFirst(state.documents.map((document) => (document.id === id ? saved : document))) })
    return true
  } catch (error) {
    toast("Couldn't save the document", { description: (error as Error).message })
    await load()
    return false
  }
}

export async function deleteDocument(id: number) {
  await api<null>(`/api/documents/${id}`, { method: 'DELETE' })
  commit({ documents: state.documents.filter((document) => document.id !== id) })
}
