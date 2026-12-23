// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { saveDocumentText, updateDocument, useDocuments } from './documents'

vi.mock('@/design-system/components/toast', () => ({ toast: () => {} }))
vi.mock('./live', () => ({ onChange: () => () => {} }))

test('a refused save puts the server’s copy back, even when a load was already on its way', async () => {
  const saved = [{ id: 1, title: 'Saved', updatedAt: '2026-12-21T10:00:00.000Z' }]
  const answers: (() => void)[] = []
  vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
    const response = init?.method === 'PATCH' ? Response.json({ error: 'Refused' }, { status: 400 }) : Response.json(saved)
    return new Promise((resolve) => answers.push(() => resolve(response)))
  })
  const answer = (index: number) =>
    act(async () => {
      answers[index]!()
      await new Promise((resolve) => setTimeout(resolve))
    })

  const { result, unmount } = renderHook(useDocuments)
  await answer(0)
  window.dispatchEvent(new Event('focus'))
  let update!: Promise<boolean>
  await act(async () => void (update = updateDocument(1, { title: 'Refused' })))
  expect(result.current[0]!.title).toBe('Refused')
  await answer(2)
  await answer(1)
  await answer(3)

  expect(await update).toBe(false)
  expect(result.current[0]!.title).toBe('Saved')
  unmount()
})

test('two quick saves go in order, and the newer text stays (TCK-278)', async () => {
  const answers: (() => void)[] = []
  vi.stubGlobal('fetch', (_: string, init?: RequestInit) => {
    const sent = init?.body ? JSON.parse(init.body as string) : undefined
    const response = Response.json(sent ? { id: 1, updatedAt: '2026-12-21T10:00:00.000Z', ...sent } : [{ id: 1, content: 'old', updatedAt: '' }])
    return new Promise((resolve) => answers.push(() => resolve(response)))
  })
  const answer = (index: number) =>
    act(async () => {
      answers[index]!()
      await new Promise((resolve) => setTimeout(resolve))
    })

  const { result, unmount } = renderHook(useDocuments)
  await answer(0)
  await act(async () => {
    void updateDocument(1, { content: 'first' })
    void updateDocument(1, { content: 'second' })
  })
  // The second waits for the first one's answer, which doesn't show over it.
  expect(answers).toHaveLength(2)
  await answer(1)
  expect(result.current[0]!.content).toBe('second')
  await answer(2)
  expect(result.current[0]!.content).toBe('second')
  unmount()
})

test('a text refused because someone else changed it shows theirs, and isn’t a failure (TCK-299)', async () => {
  let stored = 'v1'
  const bases: (string | null)[] = []
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (init?.method !== 'PATCH') return Response.json([{ id: 1, content: stored, updatedAt: '' }])
    bases.push(new Headers(init.headers).get('x-tack-base'))
    return Response.json({ error: 'The content changed since this save started', current: stored }, { status: 409 })
  })
  const { result, unmount } = renderHook(useDocuments)
  await act(async () => {})
  stored = 'theirs'
  let saved: unknown
  await act(async () => void (saved = await saveDocumentText(1, 'content', 'mine', 'v1')))
  expect(saved).toEqual({ current: 'theirs' })
  expect(bases).toEqual([expect.stringMatching(/^content 2-/)])
  expect(result.current[0]!.content).toBe('theirs')
  unmount()
})
