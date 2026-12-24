import { api } from './api'
import { reloadIssues } from './issues'
import { shrinkImage } from './shrink-image'

// An agent (Claude, a script) acts in Tack as its own user, with a token for the MCP server instead of a password.
export type Agent = { id: string; name: string; avatarUrl: string | null; connected: boolean; webhookUrl: string | null; createdAt: string }

export const listAgents = () => api<Agent[]>('/api/agents')

// The token comes back only here, once. The people list reloads so the new agent can be assigned at once.
export async function addAgent(name: string) {
  const added = await api<{ agent: Agent; token: string }>('/api/agents', { method: 'POST', body: JSON.stringify({ name }) })
  await reloadIssues()
  return added
}

// Replaces the agent's token: the old one stops working at once.
export const newAgentToken = (id: string) => api<{ token: string }>(`/api/agents/${id}/token`, { method: 'POST' }).then((answer) => answer.token)

export const revokeAgentToken = (id: string) => api<null>(`/api/agents/${id}/token`, { method: 'DELETE' })

// Sets the agent's webhook, or its new address. The secret that signs every delivery comes back once, when the webhook is
// new; a changed address keeps it and answers null.
export const setAgentWebhook = (id: string, url: string) =>
  api<{ webhookUrl: string; secret: string | null }>(`/api/agents/${id}/webhook`, { method: 'PUT', body: JSON.stringify({ url }) })

export const removeAgentWebhook = (id: string) => api<null>(`/api/agents/${id}/webhook`, { method: 'DELETE' })

// With a project, the agent works in that one unless told otherwise. Quoted: zsh reads a bare ? as a pattern.
export const connectCommand = (token: string, projectKey?: string) =>
  `claude mcp add --transport http tack "${location.origin}/api/mcp${projectKey ? `?project=${projectKey}` : ''}" --header "Authorization: Bearer ${token}"`

// Makes an image the agent's picture, shrunk first when it's large, as your own is. The people list reloads, so the
// picture shows everywhere at once.
export async function setAgentAvatar(id: string, file: File) {
  const agent = await api<Agent>(`/api/agents/${id}/avatar`, { method: 'POST', body: await shrinkImage(file) })
  await reloadIssues()
  return agent
}

export async function removeAgentAvatar(id: string) {
  const agent = await api<Agent>(`/api/agents/${id}/avatar`, { method: 'DELETE' })
  await reloadIssues()
  return agent
}
