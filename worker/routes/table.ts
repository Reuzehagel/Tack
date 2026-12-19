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

export const error = (status: number, message: string) => Response.json({ error: message }, { status })

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}
