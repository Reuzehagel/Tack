// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type { InboxEntry } from '@/data/inbox'
import type { Question } from '@/data/questions'
import InboxList from './inbox-list'

type LinkProps = { params: { key: string }; hash?: string; children: ReactNode; 'aria-current'?: 'page' }
vi.mock('@tanstack/react-router', () => ({
  Link: ({ params, hash, children, 'aria-current': current }: LinkProps) => (
    <a href={`/inbox/${params.key}${hash ? `#${hash}` : ''}`} aria-current={current}>
      {children}
    </a>
  ),
}))
vi.mock('@/data/activity', () => ({ preloadIssue: () => {} }))
vi.mock('@/data/issues', () => ({
  useIssueByKey: (key: string) => (key ? { number: Number(key.split('-')[1]) } : undefined),
  useIssues: () => [],
  usePersonName: () => (id: string) => (id === 'ada' ? 'Ada' : 'Grace'),
  usePeople: () => [],
}))

vi.mock('@/data/session', () => ({ getMe: () => ({ id: 'ada' }) }))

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
      <InboxList questions={[]} entries={entries} open={open} onArchive={onArchive} />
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
  const list = (open?: string) => <InboxList questions={[]} entries={entries} open={open} onArchive={() => {}} />
  const { rerender } = render(list('TCK-2'))
  expect(document.activeElement).toBe(document.body)
  rerender(list('TCK-3'))
  ;(document.activeElement as HTMLElement).blur()
  rerender(list())
  expect(document.activeElement).toBe(link(3))
})

test('a row says its status, and its Archive key press moves focus to the next row', () => {
  render(<InboxList questions={[]} entries={entries} onArchive={() => {}} />)
  expect(link(1).textContent).toContain('Todo')
  const [archive] = screen.getAllByRole('button', { name: /^Archive/ })
  archive!.focus()
  fireEvent.click(archive!, { detail: 0 })
  expect(document.activeElement).toBe(link(2))
})

const question = (id: number, issueNumber: number): Question => ({
  id,
  issueNumber,
  key: `TCK-${issueNumber}`,
  title: `Issue ${issueNumber}`,
  body: '@Ada which one?',
  createdAt: '2026-12-11T10:00:00.000Z',
  askedBy: 'grace',
  askedOf: 'ada',
  options: [
    { label: 'This one', reason: '' },
    { label: 'That one', reason: '' },
  ],
  blocking: true,
  answer: null,
  withdrawnAt: null,
  withdrawnBy: null,
})

test('a comment row says who and what, without your own name in front, and opens at the comment', () => {
  const one = entry(1)
  one.latest.reason = 'mention'
  one.latest.event = {
    id: 40,
    userId: 'grace',
    createdAt: '2026-12-11T10:00:00.000Z',
    editedAt: null,
    kind: 'comment',
    body: '@Ada **ready** for you',
  } as never
  render(<InboxList questions={[]} entries={[one]} onArchive={() => {}} />)
  expect(screen.getByText('ready for you')).toBeTruthy()
  expect(screen.getByText('Grace')).toBeTruthy()
  expect(link(1).getAttribute('href')).toBe('/inbox/TCK-1#comment-40')
})

test('of two questions on the open issue, only the one it opened at is marked open', () => {
  render(<InboxList questions={[question(51, 7), question(50, 7)]} entries={entries} open="TCK-7" hash="comment-50" onArchive={() => {}} />)
  const current = screen.getAllByRole('link').filter((row) => row.getAttribute('aria-current') === 'page')
  expect(current.map((row) => row.getAttribute('href'))).toEqual(['/inbox/TCK-7#comment-50'])
})

test('E leaves a question alone: only an answer takes it off the list', () => {
  const onArchive = vi.fn()
  render(<InboxList questions={[question(50, 7)]} entries={entries} onArchive={onArchive} />)
  link(7).focus()
  fireEvent.keyDown(document.activeElement!, { key: 'e' })
  expect(onArchive).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(link(7))
})
