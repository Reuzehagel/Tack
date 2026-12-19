// OAuth for the MCP server (TCK-5), so claude.ai's connectors and the Claude apps can connect: Cloudflare's
// workers-oauth-provider is the authorization server (discovery, dynamic client registration, the token endpoint, with
// its clients, grants and tokens in the OAUTH_KV namespace) and the resource server around /api/mcp (the 401 challenge,
// its metadata, the audience check). Tack's own part is the consent step: GET /api/oauth/authorize checks the request
// and sends the browser to the app's /authorize page, where a signed-in person allows it as themself or as an agent.
// A token made here works on /api/mcp alone; an agent's own tack_ token never comes through this file.
import { AuthorizationError, OAuthAuthorizationServer, OAuthResourceServer } from '@cloudflare/workers-oauth-provider'
import { hashToken } from './auth'
import { publicOrigin } from './github-app'
import { type User, error, readJson, userColumns } from './routes/table'

// What a token carries: who it acts as, and their session version when it was allowed. Bumping the version (signing
// out other sessions, a new password, revoking or replacing an agent's token) ends the connection.
type Props = { userId: string; version: number }
type ServeMcp = (request: Request, env: Env, user: User) => Promise<Response>

const paths = { authorize: '/api/oauth/authorize', token: '/api/oauth/token', register: '/api/oauth/register', consent: '/api/oauth/consent' }

// One pair per address Tack is reached at: the library fixes its issuer and resource when it's made. null where it
// refuses the address (plain http anywhere but localhost), and there Tack has no OAuth.
const made = new Map<string, { authorization: OAuthAuthorizationServer<Env>; resource: OAuthResourceServer<Env, Props> } | null>()
function serversFor(origin: string, serveMcp: ServeMcp) {
  if (!made.has(origin)) {
    // Self-hosted, the address comes from the Host header, which anyone can vary: never more than a few kept.
    if (made.size >= 8) made.clear()
    try {
      const mcp = `${origin}/api/mcp`
      const authorization = new OAuthAuthorizationServer<Env>({
        issuer: origin,
        resources: [mcp],
        authorizeEndpoint: paths.authorize,
        tokenEndpoint: paths.token,
        clientRegistrationEndpoint: paths.register,
      })
      const resource = new OAuthResourceServer<Env, Props>({
        resourceMetadata: { resource: mcp, authorization_servers: [origin], resource_name: 'Tack' },
        validateToken: (env) => async (audience, token) => {
          const valid = await authorization.validateToken<Props>(audience, token, env)
          if (!valid) return null
          const current = await env.DB.prepare('SELECT 1 FROM users WHERE id = ? AND session_version = ?')
            .bind(valid.props.userId, valid.props.version)
            .first()
          if (current) return valid
          // Signed out since: the grant goes too, so its refresh token can't mint another access token.
          const oauth = authorization.getOAuthApi(env)
          const held = await oauth.unwrapToken(token)
          if (held) await oauth.revokeGrant(held.grantId, held.userId)
          return null
        },
        handler: {
          async fetch(request, env, ctx) {
            const user = await env.DB.prepare(`SELECT ${userColumns} FROM users WHERE id = ?`).bind(ctx.props.userId).first<User>()
            return user ? serveMcp(request, env, user) : error(401, 'Sign in first')
          },
        },
      })
      made.set(origin, { authorization, resource })
    } catch {
      made.set(origin, null)
    }
  }
  return made.get(origin)!
}

// The request at the address people use: behind a proxy that ends TLS the Worker sees http, and the library compares
// every URL with its https issuer.
const atPublicOrigin = (request: Request) => {
  const url = new URL(request.url)
  const origin = publicOrigin(request)
  return origin === url.origin ? request : new Request(origin + url.pathname + url.search, request)
}

// Tests call fetch with no context; nothing here needs one to outlive the request.
const contextOr = (ctx?: ExecutionContext) => ctx ?? ({ waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext)

const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
const consentKey = async (handle: string) => `tack:consent:${await hashToken(handle)}`

// The routes that need no session: discovery, registration, the token endpoint and the start of authorization.
export async function oauthRoutes(request: Request, env: Env, path: string, serveMcp: ServeMcp, ctx?: ExecutionContext): Promise<Response | null> {
  const protocol = path.startsWith('/.well-known/oauth-') || path === paths.token || path === paths.register
  if (!protocol && path !== paths.authorize) return null
  const servers = env.OAUTH_KV && serversFor(publicOrigin(request), serveMcp)
  if (!servers) return error(404, 'Not found')
  const { authorization, resource } = servers
  const asked = atPublicOrigin(request)

  if (path === paths.authorize) {
    if (request.method !== 'GET') return error(405, 'Open this address in a browser')
    const oauth = authorization.getOAuthApi(env)
    try {
      const authRequest = await oauth.parseAuthRequest(asked)
      const { clientName, redirectHost, redirectIsLoopback } = await oauth.describeConsent(authRequest)
      const consent = await oauth.beginConsent(authRequest)
      // What the consent page shows, kept here rather than in its URL, where a link could say anything.
      await env.OAUTH_KV.put(await consentKey(consent.handle), JSON.stringify({ clientName, redirectHost, redirectIsLoopback }), {
        expirationTtl: 600,
      })
      consent.headers.set('location', `/authorize?handle=${encodeURIComponent(consent.handle)}`)
      consent.headers.set('cache-control', 'no-store')
      return new Response(null, { status: 302, headers: consent.headers })
    } catch (cause) {
      if (!(cause instanceof AuthorizationError)) throw cause
      // Back to the client only once the library has checked its redirect address; anything else is shown here.
      return cause.redirectTo ? new Response(null, { status: 302, headers: { location: cause.redirectTo } }) : text(400, cause.description)
    }
  }
  // Each registration stores a client, so it shares sign-in's limit per address.
  if (path === paths.register && !(await env.LOGIN_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? 'local' })).success) {
    return error(429, 'Too many attempts. Wait a minute and try again.')
  }
  const server = path.startsWith('/.well-known/oauth-protected-resource') ? resource : authorization
  return server.fetch(asked, env, contextOr(ctx))
}

// /api/mcp for a request with an OAuth token, or with nothing that signs it in: the library checks the token and
// answers a missing or dead one with the 401 that starts a client's sign-in. null where this address has no OAuth.
export function mcpOverOAuth(request: Request, env: Env, serveMcp: ServeMcp, ctx?: ExecutionContext) {
  const servers = env.OAUTH_KV && serversFor(publicOrigin(request), serveMcp)
  return servers ? servers.resource.fetch(atPublicOrigin(request), env, contextOr(ctx)) : null
}

// The consent page's two calls, as the signed-in person: what is asking, and their answer. Here, not in route(), so
// no MCP tool reaches them.
export async function consentRoutes(request: Request, env: Env, path: string, user: User): Promise<Response | null> {
  if (path !== paths.consent) return null
  const servers = env.OAUTH_KV && serversFor(publicOrigin(request), async () => error(404, 'Not found'))
  if (!servers) return error(404, 'Not found')
  // A person in their browser: never a token, and never an agent's own browser session.
  const person = await env.DB.prepare('SELECT session_version AS version FROM users WHERE id = ? AND is_agent = 0').bind(user.id).first<Props>()
  if (request.headers.has('authorization') || !person) return error(403, 'Only a person can connect an app')
  const expired = () => error(404, 'This request has expired. Start connecting again from the app.')

  if (request.method === 'GET') {
    const handle = new URL(request.url).searchParams.get('handle') ?? ''
    const details = await env.OAUTH_KV.get(await consentKey(handle), 'json')
    return details ? Response.json(details) : expired()
  }
  if (request.method !== 'POST') return null
  const { handle, allow, as } = ((await readJson(request)) ?? {}) as { handle?: unknown; allow?: unknown; as?: unknown }
  if (typeof handle !== 'string' || typeof allow !== 'boolean') return error(400, 'handle and allow are required')
  // Themself, or any agent: every person can already make an agent's token in Settings → Agents.
  const actor =
    as === undefined || as === user.id
      ? { userId: user.id, version: person.version }
      : typeof as === 'string'
        ? await env.DB.prepare('SELECT id AS userId, session_version AS version FROM users WHERE id = ? AND is_agent = 1').bind(as).first<Props>()
        : null
  if (!actor) return error(400, 'No such agent')

  const oauth = servers.authorization.getOAuthApi(env)
  // The library reads its own cookie, which binds the handle to this browser; the body is ours and already read.
  const browser = new Request(atPublicOrigin(request).url, { headers: request.headers })
  try {
    await env.OAUTH_KV.delete(await consentKey(handle))
    if (!allow) {
      const denied = await oauth.denyConsent(browser, handle)
      denied.headers.delete('location')
      return Response.json({ redirectTo: denied.redirectTo }, { headers: denied.headers })
    }
    const approved = await oauth.approveConsent(browser, handle)
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: actor.userId,
      metadata: { allowedBy: user.id },
      scope: [],
      props: actor,
    })
    return Response.json({ redirectTo }, { headers: approved.headers })
  } catch (cause) {
    if (cause instanceof AuthorizationError) return expired()
    throw cause
  }
}
