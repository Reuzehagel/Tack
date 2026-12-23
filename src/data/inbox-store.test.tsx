// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('./live', () => ({ onChange: () => () => {} }))

// The server's side: what GET /api/inbox answers, and every change sent to it.
let server: unknown
const sent: string[] = []
beforeEach(() => {
  vi.resetModules()
  sent.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      if (init.method) sent.push([init.method, path, init.body].filter(Boolean).join(' '))
      if (path.startsWith('/api/issues')) return Response.json({ issues: [], labels: [], users: [], projects: [] })
      if (path.startsWith('/api/inbox?')) return server ? Response.json(server) : Response.json({ error: 'Down' }, { status: 500 })
      return new Response(null, { status: 204 })
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const item = (id: number, issue: number, readAt: string | null) => ({
  id,
  reason: 'mention',
  readAt,
  archivedAt: null,
  issue: { number: issue, key: `TCK-${issue}`, title: 'An issue', status: 'todo' },
  event: { id, userId: 'grace', createdAt: '2026-12-11T10:00:00.000Z', kind: 'created' },
})

test('an open issue is marked read as it opens and when something new arrives, and stays unread when marked so by hand', async () => {
  server = [item(4, 1, null)]
  const { markRead, reloadInbox, useInbox, useReadWhileOpen } = await import('./inbox')
  const { result } = renderHook(() => {
    useReadWhileOpen(1)
    return useInbox()
  })
  await waitFor(() => expect(result.current?.[0]?.readAt).toBeTruthy())
  expect(sent).toEqual(['PATCH /api/inbox {"issues":[1],"read":true}'])

  await act(() => markRead([1], false))
  expect(result.current?.[0]?.readAt).toBeNull()

  server = [item(5, 1, null), item(4, 1, null)]
  await act(() => reloadInbox())
  await waitFor(() => expect(result.current?.every((one) => one.readAt)).toBe(true))
})

test('an issue marked unread before it opened again is read by opening it', async () => {
  server = [item(4, 1, null), item(3, 2, '2026-12-11T11:00:00.000Z')]
  const { useInbox, useReadWhileOpen } = await import('./inbox')
  const { result, rerender } = renderHook(
    ({ issue }) => {
      useReadWhileOpen(issue)
      return useInbox()
    },
    { initialProps: { issue: 2 } },
  )
  await waitFor(() => expect(result.current).toBeDefined())
  expect(sent).toEqual([])
  rerender({ issue: 1 })
  await waitFor(() => expect(sent).toHaveLength(1))
})

test('undoing Archive all brings unread issues back unread, and read ones read', async () => {
  server = [item(4, 1, null), item(3, 2, '2026-12-11T11:00:00.000Z')]
  const { archiveAll, inboxEntries, useInbox } = await import('./inbox')
  const { result } = renderHook(() => useInbox())
  await waitFor(() => expect(result.current).toBeDefined())
  const state = () => inboxEntries(result.current!).map((entry) => [entry.latest.issue.number, entry.unread, entry.archived])

  let undo!: () => Promise<void>
  await act(async () => {
    undo = archiveAll(inboxEntries(result.current!))
  })
  expect(state()).toEqual([
    [1, false, true],
    [2, false, true],
  ])
  await act(() => undo())
  expect(state()).toEqual([
    [1, true, false],
    [2, false, false],
  ])
  expect(sent).toContain('PATCH /api/inbox {"issues":[1],"read":false}')
})

test('a failed first load says so, until one succeeds', async () => {
  server = undefined
  const { reloadInbox, useInboxFailed } = await import('./inbox')
  const { result } = renderHook(() => useInboxFailed())
  await waitFor(() => expect(result.current).toBe(true))
  server = []
  await act(() => reloadInbox())
  expect(result.current).toBe(false)
})
