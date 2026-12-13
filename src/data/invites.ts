import { api } from './api'

// A link that lets one email make its account, good for 7 days. Only its maker sees the link, once.
export type Invite = { id: string; email: string; invitedBy: string | null; createdAt: string; expiresAt: string }

export const listInvites = () => api<Invite[]>('/api/invites')

// The same email again gets a new link, and the old one stops working. Resolves to the link.
export const invite = (email: string) =>
  api<{ invite: Invite; token: string }>('/api/invites', { method: 'POST', body: JSON.stringify({ email }) }).then(
    (answer) => `${location.origin}/join/${answer.token}`,
  )

export const revokeInvite = (id: string) => api<null>(`/api/invites/${id}`, { method: 'DELETE' })
