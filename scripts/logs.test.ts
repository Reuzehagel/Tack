import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { type LogEvent, failure, report, safePath } from './logs.ts'

const code = 'Zk3_xQ-9'
const event = (id: string, timestamp: number, url: string, rest: object = {}): LogEvent => ({
  timestamp,
  $metadata: { id },
  $workers: { event: { request: { method: 'GET', url }, response: { status: 200 } }, outcome: 'ok', scriptVersion: { id: 'abcdef12-3456' }, ...rest },
})

test('every signed-out route with something in its path prints without it', () => {
  // The Worker's own list, so a new kind of link that safePath doesn't know fails here.
  const source = readFileSync('worker/routes/sign-in.ts', 'utf8')
  const prefixes = [...source.matchAll(/\/\^((?:\\\/[\w-]+)+)\\\/\(/g)].map((match) => match[1]!.replaceAll('\\', ''))
  expect(prefixes).toEqual(expect.arrayContaining(['/api/sign-in', '/api/join', '/api/reset']))
  for (const prefix of prefixes) expect(safePath(`https://tack.test${prefix}/${code}`)).toBe(`${prefix}/…`)
})

test.each([
  [`/join/${code}`, '/join/…'],
  [`/reset/${code}/`, '/reset/…/'],
  [`/api/Sign-In/${code}/more`, '/api/Sign-In/…/…'],
  [`//api/sign-in//${code}`, '//api/sign-in//…'],
  [`/api/sign-in%2F${code}`, '/api/…'],
  [`/api/issues%3Fcode=${code}`, '/api/…'],
  [`/api/github/user/callback?code=${code}&state=x`, '/api/github/user/callback'],
  [`/issues/tack_${'a1B2'.repeat(11)}`, '/issues/…'],
  ['/api/issues/309/comments', '/api/issues/309/comments'],
  ['/api/agent-sign-in', '/api/agent-sign-in'],
  ['/', '/'],
])('%s prints as %s', (path, printed) => {
  expect(safePath(`https://tack.test${path}`)).toBe(printed)
})

test('an address that isn’t one prints nothing of itself', () => {
  expect(safePath(`sign-in/${code}`)).toBe('…')
})

test('prints each request once, oldest first, with the outcome when it had no response', () => {
  const canceled = event('b', 2000, 'https://tack.test/api/changes', {
    event: { request: { method: 'GET', url: 'https://tack.test/api/changes' } },
    outcome: 'canceled',
  })
  const first = event('a', 1000, 'https://tack.test/api/issues?q=secret')
  expect(report({ events: { events: [canceled, first, first] } }, 0)).toEqual({
    lines: ['1970-01-01T00:00:01.000Z  GET     /api/issues  200  abcdef12', '1970-01-01T00:00:02.000Z  GET     /api/changes  canceled  abcdef12'],
    warnings: [],
  })
})

test('nothing else an event holds is printed', () => {
  const request = { method: 'GET', url: `https://tack.test/api/sign-in/${code}?to=/${code}`, headers: { cookie: code, authorization: code } }
  const secret = { ...event('a', 1000, ''), source: { message: code }, $workers: { event: { request, path: code, search: { code } }, outcome: 'ok' } }
  expect(JSON.stringify(report({ events: { events: [secret] } }, 0))).not.toContain(code)
})

test('an answer at the limit says it’s cut off and how to get the rest, counting events Cloudflare repeated', () => {
  const newest = event('b', 5000, 'https://tack.test/')
  const { warnings } = report({ events: { events: [newest, newest, event('a', 3000, 'https://tack.test/')] } }, 1000, 3)
  expect(warnings).toEqual([expect.stringMatching(/^Cut off.* pnpm logs 1970-01-01T00:00:01\.000Z 1970-01-01T00:00:03\.001Z$/)])
})

test('a sampled answer says so, and one with no list of events isn’t read as none', () => {
  expect(report({ events: { events: [] }, statistics: { abr_level: 10 } }, 0).warnings).toEqual([expect.stringMatching(/^Sampled/)])
  expect(() => report({}, 0)).toThrow('no list of events')
})

test('a failure names its kind and status, never cf’s text', () => {
  const said = failure(`{"error":{"kind":"api","message":"No ${code}","status":400}}`)
  expect(said).toContain('(api 400)')
  expect(said).not.toContain(code)
  expect(failure(`Bearer ${code}`)).not.toContain(code)
})
