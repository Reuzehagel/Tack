// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ComponentType, ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { Route } from './reviews'

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: object) => ({ options, useSearch: () => ({}) }),
  useNavigate: () => () => {},
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}))
vi.mock('@/data/session', () => ({ getMe: () => ({ id: 'ada' }), sessionExpired: () => {} }))
vi.mock('@/data/issues', () => ({ useIssues: () => [], usePeople: () => [] }))
vi.mock('@/data/questions', () => ({ useOpenQuestions: () => [], waitingOn: () => [] }))

const Reviews = (Route as unknown as { options: { component: ComponentType } }).options.component

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const others = [{ repo: 'tack/tack', number: 1, title: 'One', state: 'open', author: 'octocat', authorId: null, issues: [] }]
const serve = (pullRequests: object[] | null, githubLogin: string | null) =>
  vi.stubGlobal('fetch', async (path: string) =>
    path === '/api/github'
      ? Response.json({ githubLogin })
      : pullRequests
        ? Response.json(pullRequests)
        : Response.json({ error: 'Down' }, { status: 500 }),
  )

test('says so when the pull requests couldn’t load', async () => {
  serve(null, null)
  render(<Reviews />)
  expect(await screen.findByText('Couldn’t load pull requests. Reload to try again.')).toBeTruthy()
})

test('offers to link GitHub only while it isn’t linked', async () => {
  serve(others, null)
  render(<Reviews />)
  expect((await screen.findByRole('link', { name: 'link your GitHub account' })).getAttribute('href')).toBe('/settings/profile')
  cleanup()
  serve(others, 'ada-dev')
  render(<Reviews />)
  expect(await screen.findByText('None of your pull requests yet.')).toBeTruthy()
  expect(screen.queryByRole('link', { name: 'link your GitHub account' })).toBeNull()
})
