// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { addComment, deleteComment, useActivity } from './activity'

vi.mock('@/design-system/components/toast', () => ({ toast: () => {} }))
vi.mock('./live', () => ({ onChange: () => () => {}, useLiveIssue: () => {} }))
afterEach(cleanup)

const comment = (id: number, parentId: number | null = null) => ({ id, kind: 'comment', parentId, body: 'Text', reactions: [] })

// A server whose answers, each read as its request arrives, come when the test says so.
function server(feed: object[]) {
  const state = { feed }
  const answers: (() => void)[] = []
  vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
    if (init?.method === 'POST') state.feed = [...state.feed, comment(9)]
    if (init?.method === 'DELETE') state.feed = [{ ...comment(1), reopened: true }]
    const response = Response.json(init?.method === 'POST' ? comment(9) : init?.method === 'DELETE' ? null : state.feed)
    return new Promise((resolve) => answers.push(() => resolve(response)))
  })
  return (index: number) =>
    act(async () => {
      answers[index]!()
      await new Promise((resolve) => setTimeout(resolve))
    })
}

test('a load that was on its way when a comment posted doesn’t take it away', async () => {
  const answer = server([comment(1)])
  const { result } = renderHook(() => useActivity(1, 'v1'))
  act(() => void addComment(1, 'Text'))
  await answer(1)
  await answer(0)
  expect(result.current?.map((event) => event.id)).toContain(9)
  await answer(2)
  expect(result.current?.map((event) => event.id)).toEqual([1, 9])
})

test('deleting a reply loads the feed again, so the question it answered is open', async () => {
  const answer = server([comment(1), comment(2, 1)])
  const { result } = renderHook(() => useActivity(2, 'v1'))
  await answer(0)
  act(() => void deleteComment(2, 2))
  await answer(1)
  await answer(2)
  expect(result.current).toEqual([{ ...comment(1), reopened: true }])
})

test('a load keeps the events it finds unchanged the same objects, so only the others are drawn again', async () => {
  const feed = [comment(1), comment(2)]
  const answer = server(feed)
  const { result, rerender } = renderHook(({ version }) => useActivity(3, version), { initialProps: { version: 'v1' } })
  await answer(0)
  const [first, second] = result.current!
  feed.splice(1, 1, { ...comment(2), body: 'Edited' }, comment(4))
  rerender({ version: 'v2' })
  await answer(1)
  expect(result.current![0]).toBe(first)
  expect(result.current![1]).not.toBe(second)
  expect(result.current!.map((event) => event.id)).toEqual([1, 2, 4])
})
