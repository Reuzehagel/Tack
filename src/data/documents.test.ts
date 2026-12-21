// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { updateDocument, useDocuments } from './documents'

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
  act(() => void (update = updateDocument(1, { title: 'Refused' })))
  expect(result.current[0]!.title).toBe('Refused')
  await answer(2)
  await answer(1)
  await answer(3)

  expect(await update).toBe(false)
  expect(result.current[0]!.title).toBe('Saved')
  unmount()
})
