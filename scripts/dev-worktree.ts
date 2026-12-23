// node scripts/dev-worktree.ts <port>: what the `tack-<port>` entries in .claude/launch.json run. The desktop app reads
// launch.json, and starts its commands, in the checkout a session began in, which isn't the worktree the session made
// later: so this starts `pnpm dev` in the checkout whose .dev-port holds the port, whichever one it's called from.
import { spawn } from 'node:child_process'
import { listCheckouts, portOf } from './dev-port.ts'

export function checkoutOn(port: number, checkouts: string[]) {
  const checkout = checkouts.find((path) => portOf(path) === port)
  if (!checkout) throw new Error(`No checkout holds port ${port}. Run \`pnpm worktree:setup\` in your worktree and start the port it prints.`)
  return checkout
}

if (import.meta.main) {
  try {
    const port = Number(process.argv[2])
    const cwd = checkoutOn(port, listCheckouts())
    console.log(`Dev server for ${cwd} on port ${port}`)
    spawn(`pnpm dev --port ${port}`, { cwd, stdio: 'inherit', shell: true }).on('exit', (code) => process.exit(code ?? 1))
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
