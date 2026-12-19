import { isLocalHost } from '../agent-webhooks'
import { type User, userColumns } from './table'

// Local dev skips sign-in: when DEV_AUTO_SIGN_IN holds an email (cloudflare.config.ts sets it only under `pnpm dev`),
// a request with no session counts as that user. Only on a localhost address, so it does nothing on a deployed Worker.
export async function devUser(request: Request, env: Env) {
  if (!localDev(request, env)) return null
  return env.DB.prepare(`SELECT ${userColumns} FROM users WHERE email = ?`).bind(env.DEV_AUTO_SIGN_IN).first<User>()
}

export const localDev = (request: Request, env: Env) => !!env.DEV_AUTO_SIGN_IN && isLocalHost(new URL(request.url).hostname)
