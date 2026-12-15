// This checkout's dev server: the port `pnpm worktree:setup` chose (in .dev-port), else 5173. TACK_URL overrides it.
import { existsSync, readFileSync } from 'node:fs'

export const devPortFile = new URL('../.dev-port', import.meta.url)

export function devUrl() {
  if (process.env.TACK_URL) return process.env.TACK_URL
  const port = existsSync(devPortFile) ? readFileSync(devPortFile, 'utf8').trim() : '5173'
  return `http://localhost:${port}`
}
