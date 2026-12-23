// The Worker: the API under /api/. handleApi answers what takes no session, the push channel and MCP (mcp.ts); every
// other route is in the table of its area, in worker/routes/ (routes/table.ts).
import { makeSignInLink } from './agent-sign-in'
import { deliverWebhooks } from './agent-webhooks'
import { changesOf, notify } from './changes'
import { fromAnotherOrigin } from './cross-origin'
import { deliverEmails } from './notification-email'
import { githubWebhook } from './github-webhook'
import { publicOrigin } from './links'
import { handleMcp } from './mcp'
import { accountRoutes } from './routes/account'
import { agentRoutes } from './routes/agents'
import { backupRoutes } from './routes/backup'
import { commentRoutes } from './routes/comments'
import { documentRoutes } from './routes/documents'
import { githubCallbacks, githubRoutes } from './routes/github'
import { inboxRoutes } from './routes/inbox'
import { issueRoutes } from './routes/issues'
import { labelRoutes } from './routes/labels'
import { memberRoutes } from './routes/members'
import { projectRoutes } from './routes/projects'
import { pullRequestRoutes } from './routes/pull-requests'
import { questionRoutes } from './routes/questions'
import { authenticate, signInRoutes } from './routes/sign-in'
import { type User, dispatch, error, refusal } from './routes/table'
import { uploadRoutes } from './routes/uploads'
import { sweepUploads } from './sweep-uploads'

// The tabs' push channel (worker/changes.ts), a Durable Object on Workers.
export { Changes } from './changes'

// changed collects the paths of the writes that succeeded, for notify.
async function handleApi(request: Request, env: Env, path: string, ctx: ExecutionContext | undefined, changed: string[]): Promise<Response> {
  if (path === '/api/health') return Response.json({ ok: true })

  // GitHub's deliveries carry no session: the signature over their exact bytes shows they came from GitHub.
  if (path === '/api/github/webhook' && request.method === 'POST') return githubWebhook(request, env)

  if (fromAnotherOrigin(request)) return error(403, 'This came from another site, so Tack refused it')

  // Fails closed: without the secret nobody can sign in, and every other route stays locked.
  if (!env.SESSION_SECRET) return error(503, "Sign-in isn't set up on this server")
  const open = await dispatch([...githubCallbacks, ...signInRoutes], { request, env }, path)
  if (open) return open
  const user = await authenticate(request, env)
  if (user instanceof Response) return user
  // Here, not in route(): the MCP tools call route(), and a link is for an agent's own token, never a tool.
  if (path === '/api/agent-sign-in' && request.method === 'POST') return makeSignInLink(request, env.DB, user.id, publicOrigin(request))
  if (path === '/api/changes') {
    const changes = changesOf(ctx)
    if (request.headers.get('upgrade') !== 'websocket' || !changes) return error(426, 'Open it as a WebSocket')
    return changes.getByName('all').fetch(request)
  }
  if (path === '/api/mcp') {
    const hasGitHub = async () => !!(await env.DB.prepare('SELECT 1 FROM pull_requests LIMIT 1').first())
    return handleMcp(request, user, env.DB, (call) => tracked(call, route(call, env, new URL(call.url).pathname, user), changed), hasGitHub)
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
  ...accountRoutes,
  ...memberRoutes,
  ...agentRoutes,
  ...issueRoutes,
  ...pullRequestRoutes,
  ...commentRoutes,
  ...questionRoutes,
  ...inboxRoutes,
  ...labelRoutes,
  ...projectRoutes,
  ...uploadRoutes,
  ...documentRoutes,
  ...githubRoutes,
  ...backupRoutes,
]

// Every route that needs someone signed in, answered as that user. The MCP tools call it too, so they go through the
// same checks and record the same activity as the app.
const route = async (request: Request, env: Env, path: string, user: User) =>
  (await refusal(env.DB, user, request.method, path)) ?? (await dispatch(routes, { request, env, user }, path)) ?? error(404, 'Not found')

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
