// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, test, vi } from 'vitest'
import type { Issue } from '@/data/issues'
import IssueLink from './issue-link'

vi.mock('@tanstack/react-router', () => ({ Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a> }))

test('the link says the status its icon shows', () => {
  render(<IssueLink issue={{ key: 'TCK-1', title: 'Fix it', status: 'in-review' } as Issue} />)
  expect(screen.getByRole('link').textContent).toBe('In reviewTCK-1Fix it')
})
