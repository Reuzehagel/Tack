// Writes from a page on another origin (worker/cross-origin.ts) and from a tab that shows someone else, against the
// Worker with its database (worker/api-harness.ts).
import { createHmac } from 'node:crypto'
import { expect, test } from 'vitest'
import { HOOK_SECRET, PASSWORD, env, rows, signedIn } from './api-harness'
import { hashToken, newToken } from './auth'
import worker from './index'

async function send(path: string, headers: Record<string, string>, body: BodyInit = '{}', url = 'https://tack.test') {
  const request = new Request(url + path, { method: 'POST', headers: { 'content-type': 'text/plain', ...headers }, body })
  const response = await worker.fetch(request as Request<unknown, IncomingRequestCfProperties>, env)
  return response.status
}

const issue = JSON.stringify({ title: 'Forged', status: 'todo', priority: 'none' })
const elsewhere: Record<string, string>[] = [
  { 'sec-fetch-site': 'same-site', origin: 'https://other.test' },
  { 'sec-fetch-site': 'cross-site', origin: 'null' },
  { origin: 'https://other.tack.test' },
  { origin: 'https://tack.test:8443' },
  { origin: 'null' },
]

test('a page on another origin can’t write with your session, and this one can', async () => {
  const cookie = await signedIn('ada')
  for (const from of elsewhere) expect(await send('/api/issues', { cookie, ...from }, issue), JSON.stringify(from)).toBe(403)
  expect(await rows('SELECT * FROM issues')).toEqual([])
  expect(await send('/api/issues', { cookie, 'sec-fetch-site': 'same-origin', origin: 'https://tack.test' }, issue)).toBe(201)
  expect(await send('/api/issues', { cookie, origin: 'https://tack.test' }, issue)).toBe(201)
  // A script with a cookie of its own says neither.
  expect(await send('/api/issues', { cookie }, issue)).toBe(201)
})

test('a page on another origin can’t sign a browser in, or out', async () => {
  const login = JSON.stringify({ email: 'ada@tack.test', password: PASSWORD })
  for (const path of ['/api/login', '/api/setup', '/api/join', '/api/reset', '/api/logout']) {
    expect(await send(path, elsewhere[0]!, login), path).toBe(403)
  }
  expect(await send('/api/login', { 'sec-fetch-site': 'same-origin', 'cf-connecting-ip': 'origin-1' }, login)).toBe(200)
})

test('behind a proxy: the page is https and the request http, and the Host may be the proxy’s own', async () => {
  const cookie = await signedIn('ada')
  const origin = 'https://tack.example'
  expect(await send('/api/issues', { cookie, origin }, issue, 'http://tack.example')).toBe(201)
  expect(await send('/api/issues', { cookie, origin, 'sec-fetch-site': 'same-origin' }, issue, 'http://127.0.0.1:3000')).toBe(201)
  expect(await send('/api/issues', { cookie, origin, 'x-forwarded-host': 'tack.example' }, issue, 'http://127.0.0.1:3000')).toBe(201)
  expect(await send('/api/issues', { cookie, origin: 'https://other.example', 'x-forwarded-host': 'tack.example' }, issue)).toBe(403)
})

test('an agent’s token works from anywhere, on the API and MCP', async () => {
  const token = newToken()
  await rows("INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('bot', 'bot@agents.invalid', 'Bot', 1, ?)", await hashToken(token))
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  const list = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  for (const from of [{}, ...elsewhere]) {
    expect(await send('/api/issues', { ...headers, ...from }, issue)).toBe(201)
    expect(await send('/api/mcp', { ...headers, ...from }, list)).toBe(200)
  }
  // The same call on a person's cookie is a write like any other.
  expect(await send('/api/mcp', { ...elsewhere[0], cookie: await signedIn('ada') }, list)).toBe(403)
})

test('GitHub’s webhook and uploads go through', async () => {
  const signature = `sha256=${createHmac('sha256', HOOK_SECRET).update('{}').digest('hex')}`
  const delivery = { origin: 'https://github.com', 'x-github-event': 'ping', 'x-hub-signature-256': signature }
  expect(await send('/api/github/webhook', delivery)).toBe(204)
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])
  const cookie = await signedIn('ada')
  expect(await send('/api/uploads', { cookie, 'content-type': 'image/png', 'sec-fetch-site': 'same-origin' }, png)).toBe(201)
  expect(await send('/api/uploads', { cookie, 'content-type': 'image/png', ...elsewhere[0] }, png)).toBe(403)
})

test('a tab that shows someone else than the browser’s session writes nothing', async () => {
  const cookie = await signedIn('grace')
  expect(await send('/api/issues', { cookie, 'x-tack-user': 'ada' }, issue)).toBe(401)
  expect(await rows('SELECT * FROM issues')).toEqual([])
  expect(await send('/api/issues', { cookie, 'x-tack-user': 'grace' }, issue)).toBe(201)
})
