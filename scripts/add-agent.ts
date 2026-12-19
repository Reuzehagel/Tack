// Adds an agent (Claude, a script) as a user with a token instead of a password, and prints the command that connects
// Claude Code to Tack's MCP server with it: `pnpm add-agent` for the local database, `pnpm add-agent --remote` for
// Cloudflare's, `--self-hosted` for a self-hosted server's. The same name again gives the agent a new token, and the old
// one stops working. The name is an argument (`pnpm add-agent "Link Bot"`); without one it's asked for in a terminal,
// and a run with no terminal fails instead of waiting on input.
import { hashToken, newToken } from '../worker/auth.ts'
import { runSql, selfHosted } from './d1.ts'
import { devUrl } from './dev-port.ts'
import { argText, ask } from './prompt.ts'

const remote = process.argv.includes('--remote')
const given = argText(process.argv.slice(2))
if (!given && !process.stdin.isTTY) {
  console.error('Usage: pnpm add-agent <name> [--remote | --self-hosted]')
  process.exit(1)
}

console.log(`Adding an agent to the ${selfHosted ? 'self-hosted' : remote ? 'Cloudflare' : 'local'} database.`)
const name = given || (await ask('Name (as people see it, like Claude): ')).trim()
const slug = name
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '')
if (!slug) {
  console.error('The name needs a letter or digit.')
  process.exit(1)
}

// An agent never signs in with a password, so its email only has to be unique: .invalid is reserved for that.
const token = newToken()
runSql(
  `INSERT INTO users (id, email, name, is_agent, token_hash) VALUES (?, ?, ?, 1, ?)
   ON CONFLICT (email) DO UPDATE SET name = excluded.name, token_hash = excluded.token_hash, session_version = users.session_version + 1`,
  [crypto.randomUUID(), `${slug}@agents.invalid`, name, await hashToken(token)],
  { remote },
)

const address = remote || selfHosted ? "https://<Tack's address>" : devUrl()
console.log(`\n${name} can use Tack now. The token is shown only this once. Connect Claude Code with:\n`)
console.log(`claude mcp add --transport http tack ${address}/api/mcp --header "Authorization: Bearer ${token}"\n`)
