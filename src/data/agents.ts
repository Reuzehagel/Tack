import { api } from './api'
import { reloadIssues } from './issues'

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

// Sets the agent's webhook: the answer's secret, which signs every delivery, comes back only here, once.
export const setAgentWebhook = (id: string, url: string) =>
  api<{ webhookUrl: string; secret: string }>(`/api/agents/${id}/webhook`, { method: 'PUT', body: JSON.stringify({ url }) })

export const removeAgentWebhook = (id: string) => api<null>(`/api/agents/${id}/webhook`, { method: 'DELETE' })

// The command that connects Claude Code to this Tack with the token.
export const connectCommand = (token: string) =>
  `claude mcp add --transport http tack ${location.origin}/api/mcp --header "Authorization: Bearer ${token}"`
