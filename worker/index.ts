// The Worker: the API under /api/, answered by each area's routes in worker/routes/ (route table: routes/table.ts),
// plus the GitHub routes (github-routes.ts, github-webhook.ts), questions (questions.ts) and MCP (mcp.ts).
import { makeSignInLink, openSignInLink } from './agent-sign-in'
import { deliverWebhooks } from './agent-webhooks'
import { changesOf, notify } from './changes'
import { deliverEmails } from './notification-email'
import { publicOrigin } from './github-app'
import { githubCallbacks, githubRoutes } from './github-routes'
import { githubWebhook } from './github-webhook'
import { handleMcp } from './mcp'
import { questionRoutes } from './questions'
import { agentRoutes } from './routes/agents'
import { authRoutes, authenticate, signUpRoutes } from './routes/auth'
import { backupRoutes } from './routes/backup'
import { commentRoutes } from './routes/comments'
import { documentRoutes } from './routes/documents'
import { inboxRoutes } from './routes/inbox'
import { issueRoutes } from './routes/issues'
import { labelRoutes } from './routes/labels'
import { projectRoutes } from './routes/projects'
import { pullRequestRoutes } from './routes/pull-requests'
import { type User, adminOnly, dispatch, error } from './routes/table'
import { uploadRoutes } from './routes/uploads'
import { sweepUploads } from './sweep-uploads'

// The tabs' push channel (worker/changes.ts), a Durable Object on Workers.
export { Changes } from './changes'

// changed collects the paths of the writes that succeeded, for notify.
async function handleApi(request: Request, env: Env, path: string, ctx: ExecutionContext | undefined, changed: string[]): Promise<Response> {
  if (path === '/api/health') return Response.json({ ok: true })

  // GitHub's deliveries carry no session: the signature over their exact bytes shows they came from GitHub.
  if (path === '/api/github/webhook' && request.method === 'POST') return githubWebhook(request, env)

  // Fails closed: without the secret nobody can sign in, and every other route stays locked.
  if (!env.SESSION_SECRET) return error(503, "Sign-in isn't set up on this server")
  const callback = await githubCallbacks(request, env, path)
  if (callback) return callback
  const signUp = await signUpRoutes(request, env, path)
  if (signUp) return signUp
  const signInCode = path.match(/^\/api\/sign-in\/([^/]+)$/)
  if (signInCode && request.method === 'GET') return openSignInLink(request, env.DB, signInCode[1]!, env.SESSION_SECRET)
  const user = await authenticate(request, env, path)
  if (user instanceof Response) return user
  // Here, not in route(): the MCP tools call route(), and a link is for an agent's own token, never a tool.
  if (path === '/api/agent-sign-in' && request.method === 'POST') return makeSignInLink(request, env.DB, user.id, publicOrigin(request))
  if (path === '/api/changes') {
    const changes = changesOf(ctx)
    if (request.headers.get('upgrade') !== 'websocket' || !changes) return error(426, 'Open it as a WebSocket')
    return changes.getByName('all').fetch(request)
  }
  if (path === '/api/mcp') {
    // The pull-request tool shows once GitHub has sent Tack a pull request.
    const github = !!(await env.DB.prepare('SELECT 1 FROM pull_requests LIMIT 1').first())
    return handleMcp(request, user, env.DB, (call) => tracked(call, route(call, env, new URL(call.url).pathname, user), changed), github)
  }
  return tracked(request, route(request, env, path, user), changed)
}

// Notes the path of a write that succeeded.
async function tracked(request: Request, answer: Promise<Response>, changed: string[]) {
  const response = await answer
  if (request.method !== 'GET' && response.ok) changed.push(new URL(request.url).pathname)
  return response
}

// No two of these match the same method and path, so their order doesn't matter.
const routes = [
  ...authRoutes,
  ...agentRoutes,
  ...issueRoutes,
  ...pullRequestRoutes,
  ...commentRoutes,
  ...inboxRoutes,
  ...labelRoutes,
  ...projectRoutes,
  ...uploadRoutes,
  ...documentRoutes,
  ...backupRoutes,
]

// Every route that needs someone signed in, answered as that user. The MCP tools call it too, so they go through the
// same checks and record the same activity as the app.
async function route(request: Request, env: Env, path: string, user: User): Promise<Response> {
  const db = env.DB

  if (path === '/api/session') {
    const role = await db.prepare('SELECT is_admin AS admin FROM users WHERE id = ?').bind(user.id).first<{ admin: number }>()
    return Response.json({ ...user, admin: role?.admin === 1 })
  }

  // Agents (migration 0024), invites (0026), members and GitHub (0027), managed from Settings by people only: a token
  // can't make accounts or tokens, or change the GitHub link. Of people, only admins (0041) do what adminOnly names.
  const admin = adminOnly(request.method, path)
  if (admin || /^\/api\/github(\/|$)/.test(path)) {
    const role = await db
      .prepare('SELECT is_agent AS agent, is_admin AS admin FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ agent: number; admin: number }>()
    if (role?.agent) return error(403, `Agents can't ${admin ?? 'change the GitHub link'}`)
    if (admin && !role?.admin) return error(403, `Only admins can ${admin}`)
  }

  return (
    (await githubRoutes(request, env, path, user)) ??
    (await questionRoutes(request, db, path, user)) ??
    (await dispatch(routes, request, env, path, user)) ??
    error(404, 'Not found')
  )
}

export default {
  // ctx is absent only when a test calls fetch directly; then nothing is delivered.
  async fetch(request, env, ctx?: ExecutionContext) {
    const path = new URL(request.url).pathname
    if (!path.startsWith('/api/')) return new Response('Not found', { status: 404 })
    try {
      const changed: string[] = []
      const response = await handleApi(request, env, path, ctx, changed)
      // A GitHub delivery can touch any issue's pull requests, checks and status.
      if (path === '/api/github/webhook' && response.ok) changed.push('/api/issues')
      // After the write committed, without making the person wait; a delivery that fails never fails the change.
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        ctx?.waitUntil(deliverWebhooks(env, publicOrigin(request)))
        ctx?.waitUntil(deliverEmails(env, publicOrigin(request)))
        ctx?.waitUntil(notify(ctx, request.headers.get('x-tack-tab'), changed))
      }
      return response
    } catch (cause) {
      // A D1 error or a bug: Workers Logs keeps the details, the app gets the same { error } shape as any other failure.
      console.error(`${request.method} ${path} failed`, cause)
      return error(500, 'Something went wrong on the server. Try again.')
    }
  },
  async scheduled(controller, env) {
    await sweepUploads(env, controller.scheduledTime)
    // Checks and statuses only matter on a pull request's head commit; a month untouched, they're on an old one.
    const month = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')"
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM check_runs WHERE updated_at < ${month}`),
      env.DB.prepare(`DELETE FROM commit_statuses WHERE updated_at < ${month}`),
    ])
  },
} satisfies ExportedHandler<Env>
