// @vitest-environment jsdom
// Many issues changed at once: how often the list redraws as the answers come back, and that none of them undoes
// something newer (issues.oracle.test.ts holds the rest of the store).
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const toasts = vi.hoisted(() => [] as string[])
vi.mock('@/design-system/components/toast', () => ({ toast: (title: string) => toasts.push(title) }))
vi.mock('./session', () => ({ sessionExpired: () => {} }))

type Row = { number: number; key: string; status: string; labels: string[]; relations: { type: string; number: number }[]; updatedAt: string }
type Request = { method: string; path: string; answer: () => Promise<void>; drop: () => Promise<void> }
let server: { issues: Row[]; labels: { name: string }[] }
let requests: Request[]

const flush = () =>
  act(async () => {
    for (let tick = 0; tick < 50; tick++) await Promise.resolve()
  })

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  localStorage.clear()
  toasts.length = 0
  requests = []
  server = {
    issues: [1, 2, 3, 4, 5].map((number) => ({
      number,
      key: `TCK-${number}`,
      status: 'todo',
      labels: ['Bug', 'App'],
      relations: [],
      updatedAt: 'before',
    })),
    labels: [{ name: 'App' }, { name: 'Bug' }],
  }
  // It handles a request as it arrives, and its answer waits for the test.
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(String(init.body)) : {}
    const save = (number: number, patch: Partial<Row>) => {
      server.issues = server.issues.map((one) => (one.number === number ? { ...one, ...patch, updatedAt: 'after' } : one))
      return server.issues.find((one) => one.number === number)
    }
    const number = Number(path.split('/')[3])
    let data: unknown
    if (method === 'GET') data = { ...server, users: [], projects: [] }
    else if (method === 'POST') server.issues = [...server.issues, (data = { ...server.issues[0]!, number: 6, key: 'TCK-6' }) as Row]
    else if (method === 'PUT') data = [save(number, { relations: [{ type: body.type, number: Number(path.split('/').at(-1)) }] })]
    else if (path.startsWith('/api/labels')) {
      data = { name: body.name }
      server.labels = [{ name: 'App' }, { name: body.name }]
      server.issues = server.issues.map((one) => ({ ...one, labels: one.labels.map((label) => (label === 'Bug' ? body.name : label)) }))
    } else if (body.status === 'canceled') data = { error: 'Refused' }
    // Its labels come back in the server's order, not the one sent.
    else data = save(number, body.labels ? { labels: body.labels.toSorted() } : body)
    const reply = { status: 200, ok: !(data as { error?: string }).error, json: async () => data, text: async () => JSON.stringify(data) }
    return new Promise((resolve, reject) =>
      requests.push({
        method,
        path,
        answer: async () => (resolve({ ...reply, clone: () => reply }), await flush()),
        drop: async () => (reject(new TypeError('Failed to fetch')), await flush()),
      }),
    )
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// The oldest unanswered request to this path, or of this kind.
function next(what: string) {
  const at = requests.findIndex(({ method, path }) => method === what || path === what)
  if (at < 0) throw new Error(`no ${what} on its way`)
  return requests.splice(at, 1)[0]!
}
const save = (number: number) => next(`/api/issues/${number}`)

// The list on screen, loaded, with how often it has drawn since.
async function show() {
  const store = await import('./issues')
  let draws = 0
  const hook = renderHook(() => (draws++, store.useIssues()))
  await flush()
  await next('GET').answer()
  draws = 0
  return {
    store,
    draws: () => draws,
    issue: (number: number) => hook.result.current.find((one) => one.number === number)!,
    change: (numbers: number[], patch: Parameters<typeof store.updateIssue>[1]) =>
      act(async () => numbers.forEach((number) => void store.updateIssue(number, patch))),
  }
}
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

test.each([
  ['a status', { status: 'done' }],
  ['labels, given back in another order', { labels: ['Bug', 'App', 'New'] }],
] as const)('%s set on five issues draws once for the change and once for the answers, in any order', async (_, patch) => {
  const { change, draws, issue } = await show()
  await change([1, 2, 3, 4, 5], patch as never)
  expect(draws()).toBe(1)
  for (const number of [3, 1, 5, 2]) await save(number).answer()
  expect(draws()).toBe(1)
  await save(4).answer()
  expect(draws()).toBe(2)
  expect([1, 2, 3, 4, 5].map((number) => issue(number).updatedAt)).toEqual(Array(5).fill('after'))
  await wait(1_000)
  expect(draws()).toBe(2)
})

test('while a save is slow, the answers before it show within a quarter of a second', async () => {
  const { change, draws, issue } = await show()
  await change([1, 2, 3], { status: 'done' })
  await save(1).answer()
  await wait(200)
  await save(2).answer()
  expect(issue(1).updatedAt).toBe('before')
  await wait(50)
  expect([issue(1).updatedAt, issue(2).updatedAt]).toEqual(['after', 'after'])
  expect(draws()).toBe(2)
})

test('an answer that says something new shows at once', async () => {
  const { change, issue } = await show()
  // Someone else took a label off meanwhile.
  server.issues = server.issues.map((one) => ({ ...one, labels: ['App'] }))
  await change([1, 2], { status: 'done' })
  await save(1).answer()
  expect(issue(1).labels).toEqual(['App'])
})

test('a page opened before the answers are drawn shows them', async () => {
  const { change, store, issue } = await show()
  await change([1, 2], { status: 'done' })
  await save(1).answer()
  expect(issue(1).updatedAt).toBe('before')
  const page = renderHook(() => store.useIssueByKey('TCK-1'))
  expect(page.result.current?.updatedAt).toBe('after')
})

test('what happens before the answers are drawn is never undone by them', async () => {
  const { change, store, issue } = await show()
  await change([1, 2, 3], { status: 'done' })
  await save(1).answer()
  await act(async () => void store.setRelation(1, 5, 'blocks'))
  expect(issue(1).relations).toEqual([{ type: 'blocks', number: 5 }])
  await next('PUT').answer()
  await save(2).answer()
  await act(async () => void store.updateLabel('Bug', { name: 'Defect' }))
  await next('/api/labels/Bug').answer()
  await act(async () => void store.createIssue({} as never))
  await next('POST').answer()
  await change([1], { status: 'in-review' })
  await wait(1_000)
  expect(issue(1)).toMatchObject({ status: 'in-review', labels: ['Defect', 'App'], relations: [{ type: 'blocks', number: 5 }] })
  expect(issue(2)).toMatchObject({ status: 'done', labels: ['Defect', 'App'], updatedAt: 'after' })
  expect(issue(6).key).toBe('TCK-6')
})

test('a refused save says so at once and the server’s copy comes back, the others kept', async () => {
  const { change, issue } = await show()
  await change([1, 3], { status: 'done' })
  await change([2], { status: 'canceled' })
  await save(1).answer()
  await save(2).answer()
  expect(toasts).toEqual(['Couldn’t update TCK-2'])
  await save(3).answer()
  while (requests.length > 0) await next('GET').answer()
  expect([1, 2, 3].map((number) => issue(number).status)).toEqual(['done', 'todo', 'done'])
})

test('a connection dropped halfway: what was saved stays, the rest says so and goes back once it loads', async () => {
  const { change, issue } = await show()
  await change([1, 2, 3, 4], { status: 'done' })
  await save(1).answer()
  await save(2).answer()
  await save(3).drop()
  await save(4).drop()
  while (requests.length > 0) await next('GET').drop()
  expect([1, 2].map((number) => issue(number))).toMatchObject(Array(2).fill({ status: 'done', updatedAt: 'after' }))
  expect(toasts.filter((title) => title.startsWith('Couldn’t update'))).toEqual(['Couldn’t update TCK-3', 'Couldn’t update TCK-4'])
  // Neither of those two reached the server.
  server.issues = server.issues.map((one) => (one.number === 3 || one.number === 4 ? { ...one, status: 'todo' } : one))
  await act(async () => void window.dispatchEvent(new Event('focus')))
  await next('GET').answer()
  expect([1, 2, 3, 4].map((number) => issue(number).status)).toEqual(['done', 'done', 'todo', 'todo'])
})
