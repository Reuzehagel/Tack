// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { Issue, Relation } from '@/data/issues'
import IssueRelations from './issue-relations'

vi.mock('@/data/issues', () => ({ useIssues: () => [], useIssuesHere: () => true, useIssuesNear: () => [], withSubIssues: () => new Set() }))
vi.mock('./options', () => ({ relationLabels: { 'blocked-by': 'Blocked by', blocks: 'Blocks', related: 'Related' }, useIssueOptions: () => [] }))
vi.mock('./issue-link', () => ({ default: () => null }))
afterEach(cleanup)

test('a group added here goes when its relation is removed elsewhere', async () => {
  const element = (relations: Relation[]) => <IssueRelations issue={{ number: 1, parentNumber: null, relations } as unknown as Issue} />
  const { rerender } = render(element([]))
  fireEvent.click(screen.getByRole('button', { name: 'Add relation' }))
  await act(async () => screen.getByRole('menuitem', { name: 'Blocked by…', hidden: true }).click())
  const heading = () => screen.queryByRole('heading', { name: 'Blocked by', hidden: true })
  expect(heading()).toBeTruthy()
  rerender(element([{ type: 'blocked-by', number: 2 }]))
  rerender(element([]))
  expect(heading()).toBeNull()
})
