// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import PullRequests from './pull-requests'

const pr = {
  repo: 'nick/tack',
  number: 7,
  title: 'Fix it',
  url: '',
  state: 'open',
  draft: false,
  fixes: true,
  checkList: [],
  reviewers: [],
  author: 'nick',
}
vi.mock('@/data/issues', () => ({ usePeople: () => [] }))
vi.mock('@/data/questions', () => ({ useOpenQuestions: () => [], waitingOn: () => [] }))
vi.mock('@/data/pull-requests', () => ({ usePullRequests: () => ({ pullRequests: [pr], commits: [] }) }))
vi.mock('./pull-request-signals', () => ({ default: () => null }))
vi.mock('./waiting-on', () => ({ WaitingOnLine: () => null }))
vi.mock('./person-avatar', () => ({ default: () => null }))
afterEach(cleanup)

test('the merge button is named by the words on it, so voice control can click it', () => {
  render(<PullRequests issue={{ number: 1, updatedAt: '' } as Issue} />)
  expect(screen.getByRole('button', { name: 'Squash and merge' })).toBeTruthy()
})
