// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { documentParts } from '../../worker/document-parts'
import { partsHeader } from '../../worker/issue-parts'
import { createTextSync } from '@/design-system/text-sync'
import type { Document } from './documents'

vi.mock('@/design-system/components/toast', () => ({ toast: () => {} }))
vi.mock('./live', () => ({ onChange: () => () => {} }))

// Fresh each time, as after a page load: the store keeps what it holds.
let store: typeof import('./documents')
beforeEach(async () => {
  vi.resetModules()
  store = await import('./documents')
})
afterEach(() => void vi.unstubAllGlobals())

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

  const { result, unmount } = renderHook(store.useDocuments)
  await answer(0)
  window.dispatchEvent(new Event('focus'))
  let update!: Promise<boolean>
  await act(async () => void (update = store.updateDocument(1, { title: 'Refused' })))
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

  const { result, unmount } = renderHook(store.useDocuments)
  await answer(0)
  await act(async () => {
    void store.updateDocument(1, { content: 'first' })
    void store.updateDocument(1, { content: 'second' })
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
  const { result, unmount } = renderHook(store.useDocuments)
  await act(async () => {})
  stored = 'theirs'
  let saved: unknown
  await act(async () => void (saved = await store.saveDocumentText(1, 'content', 'mine', 'v1')))
  expect(saved).toEqual({ current: 'theirs' })
  expect(bases).toEqual([expect.stringMatching(/^content 2-/)])
  expect(result.current[0]!.content).toBe('theirs')
  unmount()
})

const row = (id: number, content = `Text ${id}`) => ({ id, title: `Document ${id}`, content, updatedAt: '2026-12-21T10:00:00.000Z' }) as Document
const loadAgain = () => act(async () => void window.dispatchEvent(new Event('focus')))

// A server of `rows` that answers a load in parts and saves what it's sent. asked: each load's header. sent: the ids of the
// documents in each answer.
function serve(rows: Document[]) {
  const server = { rows, asked: [] as string[], sent: [] as number[][], answer: undefined as (() => Response | Promise<Response>) | undefined }
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (init.method === 'PATCH') {
      const id = Number(path.split('/').at(-1))
      server.rows = server.rows.map((one) => (one.id === id ? { ...one, ...JSON.parse(init.body as string) } : one))
      return Response.json(server.rows.find((one) => one.id === id))
    }
    const held = new Headers(init.headers).get(partsHeader)!
    server.asked.push(held)
    if (server.answer) return server.answer()
    const parts = documentParts(server.rows, held)
    server.sent.push(parts.flatMap((part) => part.issues ?? []).map((one) => one.id))
    return Response.json({ parts })
  })
  return server
}

test('a load downloads only the parts that changed, and one that finds nothing new redraws nothing', async () => {
  const server = serve(Array.from({ length: 25 }, (_, index) => row(index + 1)))
  let draws = 0
  const { result, unmount } = renderHook(() => (draws++, store.useDocuments()))
  await act(async () => {})
  expect(result.current).toEqual(server.rows)
  const before = { draws, documents: result.current }
  await loadAgain()
  expect({ draws, documents: result.current }).toEqual(before)
  expect(result.current).toBe(before.documents)

  // Edited in the same millisecond as before: updatedAt says nothing changed.
  server.rows = server.rows.map((one) => (one.id === 12 ? row(12, 'Edited') : one)).filter((one) => one.id !== 25)
  await loadAgain()
  expect(result.current).toEqual(server.rows)
  expect(server.sent).toEqual([server.rows.map((one) => one.id).concat(25), [], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]])
  expect(result.current[0]).toBe(before.documents[0])
  unmount()
})

test('a load on its way during an edit doesn’t undo it, and the next one still corrects the screen (TCK-176)', async () => {
  const server = serve([row(1), row(2)])
  const { result, unmount } = renderHook(store.useDocuments)
  await act(async () => {})

  // Someone else's change to document 2, in an answer read before our save of document 1.
  server.rows = [row(1), row(2, 'Theirs')]
  const early = Response.json({ parts: documentParts(server.rows, 'none') })
  let arrive!: () => void
  server.answer = () => new Promise((resolve) => (arrive = () => resolve(early)))
  await loadAgain()
  await act(async () => void (await store.updateDocument(1, { content: 'Mine' })))
  await act(async () => arrive())
  expect(result.current.map((one) => one.content)).toEqual(['Mine', 'Text 2'])

  server.answer = undefined
  await loadAgain()
  expect(result.current.map((one) => one.content)).toEqual(['Mine', 'Theirs'])
  unmount()
})

test('a save the server turned into the text it already had shows the server’s copy, though its part never changed', async () => {
  const server = serve([row(1)])
  const { result, unmount } = renderHook(store.useDocuments)
  await act(async () => {})
  const theirs = server.rows
  await act(async () => void (await store.updateDocument(1, { content: 'Mine' })))
  server.rows = theirs
  await loadAgain()
  expect(server.sent.at(-1)).toEqual([])
  expect(result.current).toEqual(theirs)
  unmount()
})

test('an open editor keeps its unsaved text and takes in a change that arrives in a part', async () => {
  const server = serve([row(1), row(2)])
  let text = 'Text 1'
  const sync = createTextSync(text, {
    read: () => text,
    write: (next) => (text = next),
    commit: (next, base) => store.saveDocumentText(1, 'content', next, base),
    onState: () => {},
  })
  // As RichTextEditor takes in its value.
  const { unmount } = renderHook(() => {
    const content = store.useDocument(1)?.content
    useEffect(() => void (content !== undefined && sync.receive(content)), [content])
  })
  await act(async () => {})
  text = 'Text 1 typed'
  sync.edited()
  await loadAgain()
  expect(text).toBe('Text 1 typed')
  server.rows = [row(1, 'Text 1\n\nTheirs'), row(2)]
  await loadAgain()
  expect(text).toBe('Text 1 typed\n\nTheirs')
  await act(async () => void (await sync.save()))
  await loadAgain()
  expect(server.rows[0]!.content).toBe('Text 1 typed\n\nTheirs')
  expect(text).toBe('Text 1 typed\n\nTheirs')
  unmount()
})

test('after a lost connection a load brings what changed meanwhile, and only that', async () => {
  const server = serve([row(1), row(11)])
  const { result, unmount } = renderHook(() => [store.useDocuments(), store.useDocumentsStatus()] as const)
  await act(async () => {})
  for (const answer of [() => Promise.reject(new TypeError('Failed to fetch')), () => new Response('{"parts":[{"id":0,"ver')]) {
    server.answer = answer
    await loadAgain()
    expect(result.current).toEqual([[row(1), row(11)], 'error'])
  }
  server.answer = undefined
  await loadAgain()
  expect(result.current).toEqual([[row(1), row(11)], 'ready'])
  server.rows = [row(1), row(11, 'Edited')]
  await loadAgain()
  expect(result.current).toEqual([server.rows, 'ready'])
  expect(server.sent).toEqual([[1, 11], [], [11]])
  unmount()
})

test('a Worker older than the page, which answers a plain list, still works, before and after the new one', async () => {
  const server = serve([row(1), row(2)])
  server.answer = () => Response.json(server.rows)
  const { result, unmount } = renderHook(store.useDocuments)
  await act(async () => {})
  expect(result.current).toEqual(server.rows)
  server.answer = undefined
  await loadAgain()
  server.answer = () => Response.json(server.rows)
  server.rows = [row(2, 'Edited')]
  await loadAgain()
  expect(result.current).toEqual(server.rows)
  server.answer = undefined
  await loadAgain()
  expect(result.current).toEqual(server.rows)
  expect(server.asked.map((held) => held === 'none')).toEqual([true, true, false, true])
  unmount()
})

test('with too many documents for the header, each load asks for everything', async () => {
  const server = serve(Array.from({ length: 8000 }, (_, index) => row(index + 1)))
  const { result, unmount } = renderHook(store.useDocuments)
  await act(async () => {})
  server.rows = server.rows.slice(1)
  await loadAgain()
  expect(server.asked).toEqual(['none', 'none'])
  expect(result.current).toEqual(server.rows)
  unmount()
})

test('a session that ended, or someone else’s since, leaves for the login page, and the next page starts with nothing held', async () => {
  const server = serve([row(1)])
  const assign = vi.fn()
  vi.stubGlobal('location', { pathname: '/documents', search: '', hash: '', assign })
  const { unmount } = renderHook(store.useDocuments)
  await act(async () => {})
  server.answer = () => Response.json({ error: 'Sign in' }, { status: 401 })
  await loadAgain()
  expect(assign).toHaveBeenCalledWith(expect.stringMatching(/^\/login/))
  unmount()

  vi.resetModules()
  server.answer = undefined
  const next = renderHook((await import('./documents')).useDocuments)
  await act(async () => {})
  expect(server.asked.at(-1)).toBe('none')
  expect(next.result.current).toEqual(server.rows)
  next.unmount()
})
