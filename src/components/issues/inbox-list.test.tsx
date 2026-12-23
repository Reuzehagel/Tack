// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { InboxEntry } from '@/data/inbox'
import InboxList from './inbox-list'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ params, children, 'aria-current': current }: { params: { key: string }; children: ReactNode; 'aria-current'?: 'page' }) => (
    <a href={`/inbox/${params.key}`} aria-current={current}>
      {children}
    </a>
  ),
}))
vi.mock('@/data/activity', () => ({ preloadIssue: () => {} }))
vi.mock('@/data/issues', () => ({
  useIssueByKey: (key: string) => (key ? { number: Number(key.split('-')[1]) } : undefined),
  usePersonName: () => () => 'Grace',
  usePeople: () => [],
}))

afterEach(cleanup)

const entry = (number: number): InboxEntry => ({
  latest: {
    id: number,
    reason: 'activity',
    readAt: null,
    archivedAt: null,
    issue: { number, key: `TCK-${number}`, title: `Issue ${number}`, status: 'todo' },
    event: { id: number, userId: null, createdAt: '2026-12-11T10:00:00.000Z', kind: 'created' },
  },
  unread: false,
  archived: false,
})
const entries = [1, 2, 3].map(entry)
const link = (number: number) => screen.getByRole('link', { name: new RegExp(`TCK-${number}`) })

test('E after J archives the issue J opened, not the one opened first', () => {
  const onArchive = vi.fn()
  const list = (open: string) => (
    <main>
      <InboxList entries={entries} open={open} onArchive={onArchive} />
    </main>
  )
  const { rerender } = render(list('TCK-1'))
  link(1).focus()
  rerender(list('TCK-2'))
  expect(document.activeElement).toBe(link(2))
  fireEvent.keyDown(document.activeElement!, { key: 'e' })
  expect(onArchive).toHaveBeenCalledWith(2)
})

test('loading with an issue open leaves focus alone, and closing it goes back to its row', () => {
  const list = (open?: string) => <InboxList entries={entries} open={open} onArchive={() => {}} />
  const { rerender } = render(list('TCK-2'))
  expect(document.activeElement).toBe(document.body)
  rerender(list('TCK-3'))
  ;(document.activeElement as HTMLElement).blur()
  rerender(list())
  expect(document.activeElement).toBe(link(3))
})

test('a row says its status, and its Archive key press moves focus to the next row', () => {
  render(<InboxList entries={entries} onArchive={() => {}} />)
  expect(link(1).textContent).toContain('Todo')
  const [archive] = screen.getAllByRole('button', { name: /^Archive/ })
  archive!.focus()
  fireEvent.click(archive!, { detail: 0 })
  expect(document.activeElement).toBe(link(2))
})
