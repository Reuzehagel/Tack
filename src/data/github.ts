import { api } from './api'
import type { PullRequest } from './pull-requests'

// Tack's GitHub App (Settings → GitHub), where it's installed, the repositories it can see with the project each is
// linked to, and the signed-in person's own linked GitHub account.
export type GitHubStatus = {
  app: { slug: string; htmlUrl: string; owner: string; autoStatus: boolean; installUrl: string } | null
  installations: { id: number; account: string; accountType: string }[]
  repos: Repo[]
  githubLogin: string | null
}
export type Repo = { id: number; fullName: string; private: boolean; projectId: number | null }

export const getGitHub = () => api<GitHubStatus>('/api/github')

// Sends the browser to GitHub's new-app page with Tack's manifest, under an organization or the person's own account.
// GitHub sends it back to /api/github/app/created, which stores the app and opens Settings → GitHub again.
export async function createGitHubApp(organization: string) {
  const { action, manifest } = await api<{ action: string; manifest: string }>('/api/github/manifest', {
    method: 'POST',
    body: JSON.stringify({ organization }),
  })
  const form = document.createElement('form')
  form.method = 'post'
  form.action = action
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = 'manifest'
  field.value = manifest
  form.append(field)
  document.body.append(form)
  form.submit()
}

// Reads the installations and their repositories from GitHub again.
export const syncGitHub = () => api<GitHubStatus>('/api/github/sync', { method: 'POST' })

export const setAutoStatus = (autoStatus: boolean) => api<GitHubStatus>('/api/github', { method: 'PATCH', body: JSON.stringify({ autoStatus }) })

export const disconnectGitHub = () => api<null>('/api/github', { method: 'DELETE' })

// Sends the browser to GitHub to sign in; it comes back to Preferences → Connections.
export async function linkGitHubAccount() {
  location.href = (await api<{ url: string }>('/api/github/user', { method: 'POST' })).url
}

export const unlinkGitHubAccount = () => api<null>('/api/github/user', { method: 'DELETE' })

// Replaces the project's repositories; one linked to another project moves here.
export const setProjectRepos = (projectId: number, repoIds: number[]) =>
  api<Repo[]>(`/api/projects/${projectId}/repos`, { method: 'PUT', body: JSON.stringify({ repoIds }) })

// A pull request on the Reviews page, with the issue numbers it mentions.
export type ListedPullRequest = PullRequest & { updatedAt: string; issues: number[] }

export const listPullRequests = () => api<ListedPullRequest[]>('/api/pull-requests')
