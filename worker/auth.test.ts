import { expect, test } from 'vitest'
import { checkPassword, createSession, hashPassword, readCookie, verifyPassword, verifySession } from './auth'

test('a hashed password verifies, and only the same password does', async () => {
  const stored = await hashPassword('correct horse battery')
  expect(stored).not.toContain('correct')
  expect(await verifyPassword('correct horse battery', stored)).toBe(true)
  expect(await verifyPassword('correct horse batterY', stored)).toBe(false)
  expect(await verifyPassword('anything', 'not-a-hash')).toBe(false)
})

test('an account with no password, or no account, never signs in', async () => {
  const stored = await hashPassword('correct horse battery')
  expect(await checkPassword('correct horse battery', stored)).toBe(true)
  expect(await checkPassword('wrong', stored)).toBe(false)
  expect(await checkPassword('', null)).toBe(false)
  expect(await checkPassword('correct horse battery', null)).toBe(false)
})

test('a session names its user and version until it expires, and only under its secret', async () => {
  const now = Date.UTC(2026, 0, 1)
  const session = await createSession('ada', 3, 'secret', now)
  expect(await verifySession(session, 'secret', now)).toEqual({ userId: 'ada', version: 3 })
  expect(await verifySession(session, 'other secret', now)).toBeUndefined()
  expect(await verifySession(session, 'secret', now + 31 * 86_400_000)).toBeUndefined()
  const [, version, expires, signature] = session.split('.')
  expect(await verifySession(`grace.${version}.${expires}.${signature}`, 'secret', now)).toBeUndefined()
  expect(await verifySession(`ada.4.${expires}.${signature}`, 'secret', now)).toBeUndefined()
  expect(await verifySession(`ada.${version}.${Number(expires) + 86_400}.${signature}`, 'secret', now)).toBeUndefined()
  expect(await verifySession(`${session}.extra`, 'secret', now)).toBeUndefined()
  // A cookie from before session versions, <user id>.<expires>.<signature>.
  expect(await verifySession(`ada.${expires}.${signature}`, 'secret', now)).toBeUndefined()
  expect(await verifySession(undefined, 'secret', now)).toBeUndefined()
})

test('reads one cookie out of the header', () => {
  const request = new Request('https://tack.test', { headers: { cookie: 'a=1; tack_session=abc.def; b=2' } })
  expect(readCookie(request, 'tack_session')).toBe('abc.def')
  expect(readCookie(request, 'missing')).toBeUndefined()
})
