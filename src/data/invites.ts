import { api } from './api'

// A link that lets one email make its account, good for 7 days. Only its maker sees the link, once.
export type Invite = { id: string; email: string; invitedBy: string | null; createdAt: string; expiresAt: string }

export const listInvites = () => api<Invite[]>('/api/invites')

// Whether Tack can send email (worker/email.ts): without it, invites are links to pass on yourself.
export const emailEnabled = () => api<{ enabled: boolean }>('/api/email').then((answer) => answer.enabled)

// The same email again gets a new link, and the old one stops working. Resolves to the link, and whether it was
// emailed to them (emailError says why not when sending failed).
export const invite = (email: string) =>
  api<{ invite: Invite; token: string; sent: boolean; emailError?: string }>('/api/invites', {
    method: 'POST',
    body: JSON.stringify({ email }),
  }).then((answer) => ({ url: `${location.origin}/join/${answer.token}`, sent: answer.sent, emailError: answer.emailError }))

export const revokeInvite = (id: string) => api<null>(`/api/invites/${id}`, { method: 'DELETE' })
