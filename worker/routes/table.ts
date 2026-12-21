// The route table every area's routes (worker/routes/*.ts) are listed in: a method, a path (exact) or a pattern
// (its groups become params), and the handler that answers it as the signed-in user.
export type User = { id: string; email: string; name: string; avatarUrl: string | null }
export const userColumns = 'id, email, name, avatar_url AS avatarUrl'

// A route that needs no session: signing in and up, and GitHub's way back.
type OpenContext = { request: Request; env: Env; db: D1Database; params: string[] }
export type Context = OpenContext & { user: User }
type RouteOf<C> = [method: string, path: string | RegExp, handler: (context: C) => Promise<Response>]
export type OpenRoute = RouteOf<OpenContext>
export type Route = RouteOf<Context>

export function dispatch<C extends OpenContext>(routes: RouteOf<C>[], context: Omit<C, 'params' | 'db'>, path: string): Promise<Response> | null {
  for (const [method, pattern, handler] of routes) {
    if (context.request.method !== method) continue
    const params = typeof pattern === 'string' ? (pattern === path ? [] : undefined) : pattern.exec(path)?.slice(1)
    if (params) return handler({ ...context, db: context.env.DB, params } as C)
  }
  return null
}

// What agents may never do at this method and path, since a token can't make accounts or tokens or change the GitHub
// link, and whether of people only an admin may (migration 0041). By prefix, so a new route under one starts closed.
function restricted(method: string, path: string): { action: string; adminOnly: boolean } | undefined {
  if (/^\/api\/agents(\/|$)/.test(path)) return { action: 'manage agents', adminOnly: true }
  if (/^\/api\/invites(\/|$)/.test(path)) return { action: 'invite people', adminOnly: true }
  if (/^\/api\/members\/[^/]+(\/|$)/.test(path)) return { action: 'manage members', adminOnly: true }
  if (/^\/api\/github(\/|$)/.test(path)) {
    // Every person may read GitHub's status, link their own GitHub account and merge a pull request.
    const everyone = method === 'GET' || /^\/api\/github\/(user|pull-requests\/merge)$/.test(path)
    return { action: 'change the GitHub link', adminOnly: !everyone }
  }
  return undefined
}

// The 403 to answer instead of the route when this user may not call it, or null.
export async function refusal(db: D1Database, user: User, method: string, path: string) {
  const rule = restricted(method, path)
  if (!rule) return null
  const role = await db
    .prepare('SELECT is_agent AS agent, is_admin AS admin FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ agent: number; admin: number }>()
  if (role?.agent) return error(403, `Agents can't ${rule.action}`)
  return rule.adminOnly && !role?.admin ? error(403, `Only admins can ${rule.action}`) : null
}

export const error = (status: number, message: string) => Response.json({ error: message }, { status })

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}
