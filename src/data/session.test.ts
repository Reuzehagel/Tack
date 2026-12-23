// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest'

const unreachable = 'Couldn’t reach the server. Check your connection and try again.'
const answers = (answer: () => Promise<Response> | Response) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answer()),
  )
const lost = () => Promise.reject(new TypeError('Failed to fetch'))
const badGateway = () => new Response('<html>502</html>', { status: 502 })
const ada = { id: 'ada', email: 'ada@tack.test', name: 'Ada Lovelace', avatarUrl: null, admin: true }

// Fresh each time: the session is read once and kept.
let session: typeof import('./session')
let api: typeof import('./api').api
beforeEach(async () => {
  vi.resetModules()
  session = await import('./session')
  ;({ api } = await import('./api'))
})

test('a lost connection and an answer that isn’t JSON read as sentences, not as the browser’s error', async () => {
  answers(lost)
  await expect(api('/api/issues')).rejects.toThrow(unreachable)
  expect(await session.signIn('ada@tack.test', 'x')).toBe(unreachable)
  answers(badGateway)
  await expect(api('/api/issues')).rejects.toThrow('Something went wrong on the server. Try again.')
  answers(() => new Response('{"iss', { status: 200 }))
  await expect(api('/api/issues')).rejects.toThrow(unreachable)
  answers(() => new Response(null, { status: 204 }))
  expect(await api('/api/issues')).toBeNull()
  answers(() => Response.json({ error: 'No such issue' }, { status: 404 }))
  await expect(api('/api/issues')).rejects.toThrow('No such issue')
})

test('only a 401 means signed out', async () => {
  answers(lost)
  await expect(session.hasSession()).rejects.toThrow(unreachable)
  answers(badGateway)
  await expect(session.hasSession()).rejects.toBeInstanceOf(session.SessionUnknown)
  answers(() => Response.json({}, { status: 401 }))
  expect(await session.hasSession()).toBe(false)
  answers(() => Response.json(ada))
  expect(await session.hasSession()).toBe(true)
})

test('only a 404 means the link is dead', async () => {
  answers(() => Response.json({ error: 'gone' }, { status: 404 }))
  expect(await session.linkEmail('join', 'x')).toBe('dead')
  answers(lost)
  expect(await session.linkEmail('join', 'x')).toBe('unknown')
  answers(badGateway)
  expect(await session.linkEmail('reset', 'x')).toBe('unknown')
  answers(() => Response.json({ email: 'new@tack.test' }))
  expect(await session.linkEmail('join', 'x')).toEqual({ email: 'new@tack.test' })
})

test('requests say who the tab shows, once it knows', async () => {
  answers(() => Response.json(ada))
  await api('/api/issues')
  await session.hasSession()
  await api('/api/issues')
  const sent = vi.mocked(fetch).mock.calls.map(([, init]) => (init?.headers as Record<string, string> | undefined)?.['x-tack-user'])
  expect(sent).toEqual([undefined, undefined, 'ada'])
})

test('drafts wait for the same person to sign in again; someone else, or signing out, drops them (TCK-245)', async () => {
  vi.stubGlobal('location', { assign: () => {} })
  const { readDraft, writeDraft } = await import('@/design-system/kept-drafts')
  const signedInAs = async (user: object) => {
    answers(() => Response.json(user))
    // As a page load does after the login page.
    await session.signIn('', '')
    await session.hasSession()
  }
  await signedInAs(ada)
  writeDraft('comment-1', 'Half a thought')
  await signedInAs(ada)
  expect(readDraft('comment-1')).toBe('Half a thought')
  await signedInAs({ ...ada, id: 'grace' })
  expect(readDraft('comment-1')).toBeUndefined()
  writeDraft('comment-1', 'Hers')
  await session.signOut()
  // The closing page's last save.
  writeDraft('comment-1', 'Hers')
  expect(sessionStorage).toHaveLength(0)
  vi.unstubAllGlobals()
})

test('signing in goes back to a page of this app only', () => {
  expect(session.afterSignIn('/issues/tck-3?view=board#comment-4')).toBe('/issues/tck-3?view=board#comment-4')
  for (const to of [
    undefined,
    '//evil.example',
    '/\\evil.example',
    '/.//evil.example',
    'https://evil.example/issues',
    'javascript:alert(1)',
    'http://',
  ]) {
    expect(session.afterSignIn(to), to).toBe('/issues')
  }
})

test('an error in the address counts only when GitHub’s way back put it there', () => {
  const href = '/issues?preferences=connections&error=Call+this+number'
  expect(session.withoutForgedError('/issues?preferences=connections')).toBeUndefined()
  expect(session.withoutForgedError(href)).toBe('/issues?preferences=connections')
  vi.spyOn(document, 'cookie', 'get').mockReturnValue('a=b; __Host-tack_github_problem=Call%20this%20number')
  expect(session.withoutForgedError(href)).toBeUndefined()
})
