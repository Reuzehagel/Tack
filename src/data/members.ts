import { api } from './api'
import { reloadIssues } from './issues'

// Everyone in the workspace, people first. `email` is null for an agent; `canSignIn` means a password, or for an agent a token.
export type Member = {
  id: string
  name: string
  email: string | null
  avatarUrl: string | null
  agent: boolean
  admin: boolean
  canSignIn: boolean
  createdAt: string
}

export const listMembers = () => api<Member[]>('/api/members')

// Deletes an account (not your own). The issues reload, since its issues come back unassigned and it leaves the people list.
export async function deleteMember(id: string) {
  await api<null>(`/api/members/${id}`, { method: 'DELETE' })
  await reloadIssues()
}

// Grants the admin role or takes it away. Rejects with the server's message when it's the last admin's.
export const setAdmin = (id: string, admin: boolean) => api<null>(`/api/members/${id}`, { method: 'PATCH', body: JSON.stringify({ admin }) })

// A one-time link that sets this person's password, good for a day. Only its maker sees it, once.
export const makeResetLink = (id: string) =>
  api<{ code: string }>(`/api/members/${id}/reset-link`, { method: 'POST' }).then((answer) => `${location.origin}/reset/${answer.code}`)
