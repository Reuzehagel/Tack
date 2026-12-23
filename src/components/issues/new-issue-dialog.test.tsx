// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import Button from '@/design-system/components/button'
import NewIssueDialog from './new-issue-dialog'

const { createIssue, page } = vi.hoisted(() => ({
  createIssue: vi.fn<(issue: object) => Promise<object>>(async () => ({ key: 'TCK-9', title: 'Made' })),
  page: { mine: false },
}))
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => () => {}, useMatch: () => (page.mine ? {} : undefined) }))
vi.mock('@/design-system/components/toast', () => ({ toast: () => {} }))
vi.mock('@/data/session', () => ({ getMe: () => ({ id: 'ada' }) }))
vi.mock('@/data/issues', () => ({ createIssue, useProjects: () => [{ id: 1, name: 'Tack', archived: false }], issueKey: () => 'TCK-1' }))
vi.mock('./options', () => ({
  UNASSIGNED: 'none',
  priorityOptions: [{ value: 'none', label: 'No priority' }],
  statusOptions: [{ value: 'todo', label: 'Todo' }],
  useAssigneeOptions: () => [{ value: 'none', label: 'Unassigned' }],
}))
afterEach(cleanup)

// As the app shell does: a fresh dialog each time it opens.
function Shell() {
  const [dialog, setDialog] = useState({ open: false, key: 0 })
  return (
    <>
      <Button onClick={() => setDialog({ open: true, key: dialog.key + 1 })}>Open</Button>
      <NewIssueDialog key={dialog.key} open={dialog.open} onOpenChange={(open) => setDialog({ ...dialog, open })} />
    </>
  )
}
const button = (name: string) => screen.queryByRole('button', { name, hidden: true })
const press = (name: string) => act(async () => button(name)!.click())
const title = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Title', hidden: true })
const type = (value: string) => fireEvent.input(title(), { target: { value } })
const escape = () => act(async () => void fireEvent.keyDown(title(), { key: 'Escape' }))

test('a draft closed with Escape is offered back, until it’s restored', async () => {
  render(<Shell />)
  await press('Open')
  expect(button('Restore draft')).toBeNull()
  type('Half an issue')
  await escape()
  await press('Open')
  expect(title().value).toBe('')
  await press('Restore draft')
  expect(title().value).toBe('Half an issue')
  await press('Create issue')
  expect(createIssue).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Half an issue', assigneeId: null }))
  await press('Open')
  expect(button('Restore draft')).toBeNull()
})

test('a draft is kept as it’s typed, for when the page goes away under it (TCK-245)', async () => {
  const first = render(<Shell />)
  await press('Open')
  type('Half an issue')
  first.unmount()
  render(<Shell />)
  await press('Open')
  // Another one made meanwhile leaves it there.
  type('Something else')
  await press('Create issue')
  await press('Open')
  await press('Restore draft')
  expect(title().value).toBe('Half an issue')
  await press('Create issue')
  await press('Open')
  expect(button('Restore draft')).toBeNull()
})

test('Cancel drops the draft', async () => {
  render(<Shell />)
  await press('Open')
  type('Never mind')
  await press('Cancel')
  await press('Open')
  expect(button('Restore draft')).toBeNull()
})

test('an issue made on My issues is yours', async () => {
  page.mine = true
  render(<Shell />)
  await press('Open')
  type('Mine')
  await press('Create issue')
  expect(createIssue).toHaveBeenLastCalledWith(expect.objectContaining({ assigneeId: 'ada' }))
})
