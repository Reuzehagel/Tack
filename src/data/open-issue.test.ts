// @vitest-environment jsdom
// An issue's page on a first visit: openIssue() shows its issue before the whole list is there.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type Part, heldParts, partsHeader } from '../../worker/issue-parts'
import { textVersion } from '../../worker/text-version'

const toasts = vi.hoisted(() => [] as string[])
vi.mock('@/design-system/components/toast', () => ({ toast: (title: string) => toasts.push(title) }))
vi.mock('./session', () => ({ sessionExpired: () => {} }))
// The parts this browser kept from the last visit.
const kept = vi.hoisted(() => ({ parts: [] as unknown[] }))
vi.mock('./saved-issues', () => ({ canSave: true, savedParts: async () => kept.parts, saveParts: () => {} }))

const issue = (number: number, more: object = {}) => ({
  number,
  key: `WEB-${number}`,
  title: `Issue ${number}`,
  description: '',
  status: 'todo',
  parentNumber: null as number | null,
  formerKeys: [] as string[],
  relations: [],
  ...more,
})
const near = ({ number, key, title, status, parentNumber }: ReturnType<typeof issue>) => ({ number, key, title, status, parentNumber })
const lists = { labels: [], users: [{ id: 'ada', name: 'Ada' }], projects: [{ id: 1, name: 'Web', key: 'WEB' }] }

const part = () => ({ id: 0, version: textVersion(JSON.stringify(server)), issues: server })

// The server: it reads its issues as a request arrives, and answers when the test says.
let server: ReturnType<typeof issue>[]
type Waiting = { name: string; sent: Headers; answer: (response?: Response | Error) => Promise<void> }
let waiting: Waiting[]
beforeEach(() => {
  vi.resetModules()
  toasts.length = 0
  kept.parts = []
  waiting = []
  server = [issue(1), issue(2, { parentNumber: 1, formerKeys: ['OLD-7'] }), issue(3, { parentNumber: 2 })]
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const sent = new Headers(init.headers)
    const reply = () => {
      const key = path.split('/by-key/')[1]?.toUpperCase()
      if (key) {
        const found = server.find((one) => one.key === key || one.formerKeys.includes(key))
        const around = server.filter((one) => found && (one.number === found.parentNumber || one.parentNumber === found.number))
        return Response.json({ issue: found ?? null, near: around.map(near), ...lists })
      }
      if (path === '/api/issues') {
        const { issues, ...rest } = part()
        return Response.json({ parts: [sent.get(partsHeader) === heldParts([part()]) ? rest : { ...rest, issues }], ...lists })
      }
      const number = Number(path.split('/').pop())
      if (init.method === 'PATCH') {
        const patch = JSON.parse(init.body as string) as { status?: string }
        if (patch.status === 'canceled') return Response.json({ error: 'No' }, { status: 400 })
        server = server.map((one) => (one.number === number ? { ...one, ...patch } : one))
      }
      return Response.json(server.find((one) => one.number === number))
    }
    const response = reply()
    return new Promise((resolve, reject) =>
      waiting.push({
        name: `${init.method ?? 'GET'} ${path}`,
        sent,
        answer: (other = response) => act(async () => (other instanceof Error ? reject(other) : resolve(other))),
      }),
    )
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// The next request, answered or failed by the caller, once it's the only one on its way.
const next = async (name: string) => {
  await waitFor(() => expect(waiting.map((one) => one.name)).toEqual([name]))
  return waiting.shift()!
}
const list = 'GET /api/issues'

async function open(key: string) {
  const store = await import('./issues')
  store.openIssue(key)
  const { result } = renderHook(() => ({
    issue: store.useIssueByKey(key),
    coming: store.useIssueComing(key),
    near: store.useIssuesNear(2).map((one) => one.number),
    all: store.useIssues().length,
    status: store.useIssuesStatus(),
    projects: store.useProjects().length,
  }))
  return { store, page: () => result.current }
}

test('shows the issue and the ones near it before asking for the list, which stays loading', async () => {
  const { store, page } = await open('WEB-2')
  expect(page()).toMatchObject({ issue: undefined, coming: true })
  await (await next('GET /api/issues/by-key/web-2')).answer()
  expect(page()).toMatchObject({ issue: server[1], near: [1, 3], all: 0, status: 'loading', projects: 1 })
  expect([1, 2, 9].map(store.issueKey)).toEqual(['WEB-1', 'WEB-2', '…'])

  await (await next(list)).answer()
  expect(page()).toMatchObject({ issue: server[1], near: [1, 2, 3], all: 3, status: 'ready' })
  expect(store.issueKey(9)).toBe('#9')
})

test('a former key finds its issue, and going to its key now asks nothing more', async () => {
  const { store, page } = await open('OLD-7')
  await (await next('GET /api/issues/by-key/old-7')).answer()
  expect(page().issue?.key).toBe('WEB-2')
  store.openIssue('WEB-2')
  await next(list)
})

test('a key no issue has says so without the list', async () => {
  const { page } = await open('WEB-99')
  await (await next('GET /api/issues/by-key/web-99')).answer()
  expect(page()).toMatchObject({ issue: undefined, coming: false, status: 'loading' })
})

test('a change made before the list survives an answer read before it, and the next read asks only for what changed', async () => {
  const { store, page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  const stale = await next(list)
  const saved = store.updateIssue(2, { status: 'done' })
  const patch = await next('PATCH /api/issues/2')
  await patch.answer()
  expect(await saved).toBe(true)
  expect(page().issue?.status).toBe('done')

  await stale.answer()
  expect(page()).toMatchObject({ issue: { status: 'done' }, status: 'loading' })
  const again = await next(list)
  expect(again.sent.get(partsHeader)).not.toBe('none')
  await again.answer()
  expect(page()).toMatchObject({ issue: { status: 'done' }, all: 3, status: 'ready' })
})

test('a change still being saved as the list answers stays on screen', async () => {
  const { store, page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  const stale = await next(list)
  void store.updateIssue(2, { status: 'done' })
  const patch = await next('PATCH /api/issues/2')
  await stale.answer()
  expect(page().issue?.status).toBe('done')
  await patch.answer()
  await (await next(list)).answer()
  expect(page()).toMatchObject({ issue: { status: 'done' }, all: 3, status: 'ready' })
})

test('a change the server refuses goes back without waiting for the list, and so does the next change', async () => {
  const { store, page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  const slow = await next(list)
  const refused = store.updateIssue(2, { status: 'canceled' })
  const after = store.updateIssue(1, { status: 'done' })
  await waitFor(() => expect(waiting).toHaveLength(2))
  for (const one of waiting.splice(0)) await one.answer()
  await (await next('GET /api/issues/2')).answer()
  expect([await refused, await after]).toEqual([false, true])
  expect(toasts).toEqual(['Couldn’t update WEB-2'])
  expect(page().issue?.status).toBe('todo')
  await slow.answer()
})

test('someone else’s change during the wait shows once the list is there', async () => {
  const { store, page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  const stale = await next(list)
  server = server.map((one) => (one.number === 2 ? { ...one, title: 'Renamed' } : one))
  void store.reloadIssues()
  await stale.answer()
  await (await next(list)).answer()
  expect(page().issue?.title).toBe('Renamed')
})

test('an issue deleted before the list was read goes with it', async () => {
  const { page } = await open('WEB-2')
  const byKey = await next('GET /api/issues/by-key/web-2')
  server = server.filter((one) => one.number !== 2)
  await byKey.answer()
  expect(page().issue?.number).toBe(2)
  await (await next(list)).answer()
  expect(page()).toMatchObject({ issue: undefined, coming: false, all: 2 })
})

test('when asking for the issue fails, the list still brings it', async () => {
  const { page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer(new TypeError('Failed to fetch'))
  expect(page().coming).toBe(true)
  await (await next(list)).answer()
  expect(page()).toMatchObject({ issue: server[1], all: 3, status: 'ready' })
  expect(toasts).toEqual([])
})

test('when the list fails, the issue stays', async () => {
  const { page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  await (await next(list)).answer(new TypeError('Failed to fetch'))
  expect(page()).toMatchObject({ issue: server[1], status: 'error' })
  expect(toasts).toEqual(['Couldn’t load issues'])
})

test('once the list is here, opening an issue asks for nothing, also after a refresh that failed', async () => {
  const { store, page } = await open('WEB-2')
  await (await next('GET /api/issues/by-key/web-2')).answer()
  await (await next(list)).answer()
  void store.reloadIssues()
  await (await next(list)).answer(new TypeError('Failed to fetch'))
  expect(page().status).toBe('error')
  store.openIssue('WEB-3')
  await act(async () => {})
  expect(waiting).toEqual([])
})

test.each([0, 1])('with the last visit’s list kept, the list doesn’t wait for the issue, and either may answer first (%i)', async (first) => {
  kept.parts = [part()]
  const { page } = await open('WEB-2')
  await waitFor(() => expect(waiting.map((one) => one.name)).toEqual(['GET /api/issues/by-key/web-2', list]))
  expect(waiting[1]!.sent.get(partsHeader)).toBe(heldParts(kept.parts as Part<object>[]))
  await waiting[first]!.answer()
  expect(page()).toMatchObject({ issue: server[1], status: first === 0 ? 'loading' : 'ready' })
  await waiting[1 - first]!.answer()
  expect(page()).toMatchObject({ issue: server[1], near: [1, 2, 3], all: 3, status: 'ready' })
})
