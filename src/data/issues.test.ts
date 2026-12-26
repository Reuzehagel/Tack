// @vitest-environment jsdom
// Someone else's changes, told by the server's push, against this tab's own (the oracle beside this holds the rest).
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const toasts = vi.hoisted(() => [] as string[])
vi.mock('@/design-system/components/toast', () => ({ toast: (title: string) => toasts.push(title) }))
vi.mock('./session', () => ({ sessionExpired: () => {}, setMe: () => {} }))

class Socket {
  static open: Socket[] = []
  static OPEN = 1
  readyState = 1
  onopen?: () => void
  onmessage?: (message: { data: string }) => void
  onclose?: () => void
  constructor() {
    Socket.open.push(this)
  }
  send() {}
  close() {}
}

type Request = { method: string; path: string; answer: () => Promise<void> }
// The server: it handles a request as it arrives, and its answer waits for the test, as a slow one's does.
let server: { issues: { number: number; key: string; title: string; labels: string[] }[]; labels: { name: string }[]; users: { name: string }[] }
let down: boolean
let requests: Request[]

const flush = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve))))

beforeEach(() => {
  vi.resetModules()
  localStorage.clear()
  toasts.length = 0
  Socket.open = []
  down = false
  requests = []
  server = {
    issues: [1, 2].map((number) => ({ number, key: `TCK-${number}`, title: 'old', labels: ['Bug'] })),
    labels: [{ name: 'Bug' }],
    users: [{ name: 'Ada' }],
  }
  vi.stubGlobal('WebSocket', Socket)
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    let response: Response
    if (down) response = Response.json({ error: 'Down' }, { status: 500 })
    else if (method === 'GET') response = Response.json({ ...server, projects: [] })
    else if (path === '/api/account') response = Response.json((server.users = [{ name: 'Grace' }])[0])
    else {
      const number = Number(path.split('/').at(-1))
      server.issues = server.issues.map((one) => (one.number === number ? { ...one, ...JSON.parse(String(init.body)) } : one))
      response = Response.json(server.issues.find((one) => one.number === number))
    }
    return new Promise((resolve) => requests.push({ method, path, answer: async () => (resolve(response), await flush()) }))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// The store on screen and up to date, with the push connected.
async function show() {
  const store = await import('./issues')
  const live = await import('./live')
  const shown: string[] = []
  const hook = renderHook(() => {
    live.useLiveIssues()
    const titles = store
      .useIssues()
      .map((issue) => issue.title)
      .join()
    if (shown.at(-1) !== titles) shown.push(titles)
    return { titles, status: store.useIssuesStatus(), people: store.usePeople() }
  })
  await act(async () => Socket.open[0]!.onopen!())
  await next('GET').answer()
  return { store, shown, now: () => hook.result.current }
}

// The oldest request of this kind still unanswered.
function next(method: string) {
  const at = requests.findIndex((request) => request.method === method)
  if (at < 0) throw new Error(`no ${method} on its way`)
  return requests.splice(at, 1)[0]!
}
const reads = () => requests.filter((request) => request.method === 'GET').length

const push = () => act(async () => Socket.open.at(-1)!.onmessage!({ data: JSON.stringify({ tab: 'another', topics: [2] }) }))
// Someone else renames TCK-2, and the push says so.
async function theirs(title: string) {
  server.issues = server.issues.map((one) => (one.number === 2 ? { ...one, title } : one))
  await push()
}

test('each answer shows while others keep writing, and the last write shows once they stop', async () => {
  const { now } = await show()
  await theirs('1')
  for (const [title, before] of [
    ['2', '1'],
    ['3', '2'],
    ['4', '3'],
  ] as const) {
    await theirs(title)
    expect(reads()).toBe(1)
    await next('GET').answer()
    expect(now().titles).toBe(`old,${before}`)
  }
  await next('GET').answer()
  expect(now().titles).toBe('old,4')
  expect(reads()).toBe(0)
})

test('a save of ours that comes back while a load is on its way: its answer, older than the save, never shows', async () => {
  const { store, shown, now } = await show()
  await theirs('1')
  await act(async () => void store.updateIssue(1, { title: 'mine' }))
  await next('PATCH').answer()
  await theirs('2')
  await next('GET').answer()
  expect(now().titles).toBe('mine,old')
  await next('GET').answer()
  expect(shown).toEqual(['', 'old,old', 'mine,old', 'mine,2'])
  expect(reads()).toBe(0)
})

test('a push while a save of ours is pending: the list keeps ours, and reads once it is answered', async () => {
  const { store, shown } = await show()
  await act(async () => void store.updateIssue(1, { title: 'mine' }))
  await theirs('1')
  await next('GET').answer()
  await theirs('2')
  expect(reads()).toBe(0)
  await next('PATCH').answer()
  await next('GET').answer()
  expect(shown).toEqual(['', 'old,old', 'mine,old', 'mine,2'])
  expect(reads()).toBe(0)
})

test.each([
  ['GET', 'PATCH'],
  ['PATCH', 'GET'],
])('push, a save of ours, push, with the %s answered first: nothing older than the save shows', async (first, second) => {
  const { store, shown } = await show()
  await theirs('1')
  await act(async () => void store.updateIssue(1, { title: 'mine' }))
  await theirs('2')
  await next(first).answer()
  await next(second).answer()
  await next('GET').answer()
  expect(shown).toEqual(['', 'old,old', 'mine,old', 'mine,2'])
  expect(reads()).toBe(0)
})

test('two saves to one issue in line, answered between pushes: neither goes back', async () => {
  const { store, shown } = await show()
  await act(async () => void store.updateIssue(1, { title: 'first' }))
  await act(async () => void store.updateIssue(1, { title: 'second' }))
  await theirs('1')
  await next('PATCH').answer()
  await theirs('2')
  await next('GET').answer()
  await next('GET').answer()
  await next('PATCH').answer()
  await next('GET').answer()
  expect(shown).toEqual(['', 'old,old', 'first,old', 'second,old', 'second,2'])
  expect(reads()).toBe(0)
})

test('a load that fails between two pushes says so once, and the second push’s change still shows', async () => {
  const { now } = await show()
  down = true
  await theirs('1')
  down = false
  await theirs('2')
  await next('GET').answer()
  expect(now()).toMatchObject({ titles: 'old,old', status: 'error' })
  await next('GET').answer()
  expect(now()).toMatchObject({ titles: 'old,2', status: 'ready' })
  expect(toasts).toEqual(['Couldn’t load issues'])
  expect(reads()).toBe(0)
})

test('after a dropped connection, what changed meanwhile shows once it is back', async () => {
  const { now } = await show()
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  Socket.open[0]!.onclose!()
  server.issues = server.issues.map((one) => ({ ...one, title: 'missed' }))
  vi.advanceTimersByTime(1_000)
  vi.useRealTimers()
  expect(Socket.open).toHaveLength(2)
  await act(async () => Socket.open[1]!.onopen!())
  await next('GET').answer()
  expect(now().titles).toBe('missed,missed')
})

test('your own new name never shows as the old one, whatever is on its way', async () => {
  const { now } = await show()
  const { updateAccount } = await import('./account')
  await theirs('1')
  await act(async () => void updateAccount({ name: 'Grace' }))
  await next('PATCH').answer()
  await theirs('2')
  await next('GET').answer()
  // Read before the rename: dropped.
  expect(now()).toMatchObject({ titles: 'old,old', people: [{ name: 'Ada' }] })
  await next('GET').answer()
  expect(now()).toMatchObject({ titles: 'old,2', people: [{ name: 'Grace' }] })
})

test('a refused save resolves once a reload answers, though others keep writing', async () => {
  const { store } = await show()
  let saved: boolean | undefined
  down = true
  await act(async () => void store.updateIssue(1, { title: 'mine' }).then((value) => (saved = value)))
  await next('PATCH').answer()
  down = false
  await theirs('1')
  await next('GET').answer()
  await theirs('2')
  await next('GET').answer()
  expect(saved).toBe(false)
})

test('a filter follows a label someone else renames twice, through the name between', async () => {
  const { viewOf, setView } = await import('./view')
  await show()
  setView('issues', (view) => ({ ...view, filters: { ...view.filters, labels: ['Bug'] } }))
  const rename = async (to: string) => {
    server.labels = [{ name: to }]
    server.issues = server.issues.map((one) => ({ ...one, labels: [to] }))
    await push()
  }
  await rename('Defect')
  await rename('Fault')
  await next('GET').answer()
  expect(viewOf('issues').filters.labels).toEqual(['Defect'])
  await next('GET').answer()
  expect(viewOf('issues').filters.labels).toEqual(['Fault'])
})
