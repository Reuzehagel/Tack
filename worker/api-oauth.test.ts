// MCP over OAuth (worker/oauth.ts): a client finds the authorization server from /api/mcp's 401, registers, a person
// allows it on the consent page, and the token it gets works on /api/mcp alone, until the user it acts as is signed out.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { expect, test } from 'vitest'
import { call, env, signedIn } from './api-harness'
import { fetchAs, token } from './api-mcp-client'
import worker from './index'

const origin = 'https://tack.test'
const redirectUri = 'https://claude.ai/api/mcp/auth_callback'
const verifier = 'a-code-verifier-of-at-least-forty-three-characters'

const send = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(origin + path, { redirect: 'manual', ...init }) as Request<unknown, IncomingRequestCfProperties>, env)
const form = (path: string, fields: Record<string, string>) => send(path, { method: 'POST', body: new URLSearchParams(fields) })

async function challenge() {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}

async function register() {
  const registered = await call(
    'POST',
    '/api/oauth/register',
    { client_name: 'Claude', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none' },
    { as: null, ip: crypto.randomUUID() },
  )
  expect(registered.status).toBe(201)
  return registered.body.client_id as string
}

// The browser's side up to the consent page: the handle in the page's address, and the library's cookie.
async function authorize(clientId: string) {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state: 'the-state',
    code_challenge: await challenge(),
    code_challenge_method: 'S256',
    resource: `${origin}/api/mcp`,
  })
  const started = await send(`/api/oauth/authorize?${query}`)
  expect(started.status).toBe(302)
  const page = new URL(started.headers.get('location')!, origin)
  expect(page.pathname).toBe('/authorize')
  return { handle: page.searchParams.get('handle')!, cookie: started.headers.getSetCookie()[0]!.split(';')[0]! }
}

const answer = async (consent: { handle: string; cookie: string }, body: object, as = 'ada') =>
  call('POST', '/api/oauth/consent', { handle: consent.handle, ...body }, { cookie: `${await signedIn(as)}; ${consent.cookie}` })

// The whole flow, to the tokens of a connection that acts as `as`.
async function connect(as?: string) {
  const clientId = await register()
  const allowed = await answer(await authorize(clientId), { allow: true, as })
  expect(allowed.status).toBe(200)
  const back = new URL(allowed.body.redirectTo)
  expect(back.origin + back.pathname).toBe(redirectUri)
  expect(back.searchParams.get('state')).toBe('the-state')
  const exchanged = await form('/api/oauth/token', {
    grant_type: 'authorization_code',
    code: back.searchParams.get('code')!,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_verifier: verifier,
    resource: `${origin}/api/mcp`,
  })
  expect(exchanged.status).toBe(200)
  const tokens = (await exchanged.json()) as { access_token: string; refresh_token: string }
  return { clientId, ...tokens }
}

const whoAmI = async (accessToken: string) => {
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/api/mcp`), { fetch: fetchAs(accessToken) }))
  return client.getInstructions()
}

test('a client with no token is told where to sign in, and finds the endpoints there', async () => {
  const refused = await send('/api/mcp', { method: 'POST', body: '{}' })
  expect(refused.status).toBe(401)
  expect(refused.headers.get('www-authenticate')).toContain(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`)

  const resource = (await (await send('/.well-known/oauth-protected-resource/api/mcp')).json()) as Record<string, unknown>
  expect(resource).toMatchObject({ resource: `${origin}/api/mcp`, authorization_servers: [origin] })

  const server = (await (await send('/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>
  expect(server).toMatchObject({
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    code_challenge_methods_supported: ['S256'],
  })
})

test('a person allows a client as an agent, and its token works on /api/mcp alone', async () => {
  const { access_token: accessToken } = await connect('claude')
  expect(await whoAmI(accessToken)).toContain('You are Claude.')
  // Not a session, and not an agent's token: every other route refuses it.
  expect((await fetchAs(accessToken)(`${origin}/api/session`)).status).toBe(401)
  expect((await fetchAs(accessToken)(`${origin}/api/issues`)).status).toBe(401)
  // The agent's own token is untouched.
  expect(await whoAmI(token)).toContain('You are Claude.')
})

test('without picking an agent the client acts as the person, and signing out their other sessions ends it', async () => {
  const { access_token: accessToken, refresh_token: refreshToken, clientId } = await connect()
  expect(await whoAmI(accessToken)).toContain('You are Ada')

  expect((await call('POST', '/api/account/sign-out-others')).status).toBe(204)
  const refused = await fetchAs(accessToken)(`${origin}/api/mcp`, { method: 'POST', body: '{}' })
  expect(refused.status).toBe(401)
  expect(refused.headers.get('www-authenticate')).toContain('resource_metadata=')
  const refreshed = await form('/api/oauth/token', { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId })
  expect(refreshed.status).toBe(400)
  expect(await refreshed.json()).toMatchObject({ error: 'invalid_grant' })
})

test('a refresh token gives a new access token', async () => {
  const { refresh_token: refreshToken, clientId } = await connect('claude')
  const refreshed = await form('/api/oauth/token', { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId })
  expect(refreshed.status).toBe(200)
  expect(await whoAmI(((await refreshed.json()) as { access_token: string }).access_token)).toContain('You are Claude.')
})

test('the consent page reads what is asking, and Deny sends the client an error', async () => {
  const consent = await authorize(await register())
  const details = await call('GET', `/api/oauth/consent?handle=${encodeURIComponent(consent.handle)}`)
  expect(details.body).toEqual({ clientName: 'Claude', redirectHost: 'claude.ai', redirectIsLoopback: false })

  const denied = await answer(consent, { allow: false })
  expect(new URL(denied.body.redirectTo).searchParams.get('error')).toBe('access_denied')
  // The handle works once.
  expect((await answer(consent, { allow: true })).status).toBe(404)
})

test('only a person in the browser that started it can allow a client', async () => {
  const clientId = await register()
  // An agent's token, and an agent's own browser session.
  const byToken = await fetchAs(token)(`${origin}/api/oauth/consent`, { method: 'POST', body: JSON.stringify({ handle: 'x', allow: true }) })
  expect(byToken.status).toBe(403)
  expect((await answer(await authorize(clientId), { allow: true }, 'claude')).status).toBe(403)
  // Someone who isn't an agent can't be picked.
  expect((await answer(await authorize(clientId), { allow: true, as: 'grace' })).status).toBe(400)
  // Another browser: the handle without the cookie it was bound to.
  const { handle } = await authorize(clientId)
  expect((await call('POST', '/api/oauth/consent', { handle, allow: true })).status).toBe(404)
})

test('a request from a client nobody registered, or to another redirect address, is shown an error and never redirected', async () => {
  const unknown = await send(`/api/oauth/authorize?response_type=code&client_id=nobody&redirect_uri=${encodeURIComponent(redirectUri)}`)
  expect(unknown.status).toBe(400)
  const clientId = await register()
  const elsewhere = await send(
    `/api/oauth/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&code_challenge=${await challenge()}&code_challenge_method=S256`,
  )
  expect(elsewhere.status).toBe(400)
  expect(elsewhere.headers.get('location')).toBeNull()
})
