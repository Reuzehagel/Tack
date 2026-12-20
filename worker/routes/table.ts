// The route table every area's routes (worker/routes/*.ts) are listed in: a method, a path (exact) or a pattern
// (its groups become params), and the handler that answers it as the signed-in user.
export type User = { id: string; email: string; name: string; avatarUrl: string | null }
export const userColumns = 'id, email, name, avatar_url AS avatarUrl'

export type Context = { request: Request; env: Env; db: D1Database; user: User; params: string[] }
export type Route = [method: string, path: string | RegExp, handler: (context: Context) => Promise<Response>]

// The first route whose method and path match answers, or null when none does.
export function dispatch(routes: Route[], request: Request, env: Env, path: string, user: User): Promise<Response> | null {
  for (const [method, pattern, handler] of routes) {
    if (request.method !== method) continue
    const params = typeof pattern === 'string' ? (pattern === path ? [] : undefined) : pattern.exec(path)?.slice(1)
    if (params) return handler({ request, env, db: env.DB, user, params })
  }
  return null
}

// What a person must be an admin to do (migration 0041) at this method and path, or undefined for anyone. Reading
// GitHub's status, linking your own GitHub account and merging a pull request stay open to every person.
export function adminOnly(method: string, path: string): string | undefined {
  if (/^\/api\/agents(\/|$)/.test(path)) return 'manage agents'
  if (/^\/api\/invites(\/|$)/.test(path)) return 'invite people'
  if (/^\/api\/members\/[^/]+(\/|$)/.test(path)) return 'manage members'
  if (method !== 'GET' && /^\/api\/github(\/(manifest|sync|repos\/.+))?$/.test(path)) return 'change the GitHub link'
  return undefined
}

export const error = (status: number, message: string) => Response.json({ error: message }, { status })

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}
