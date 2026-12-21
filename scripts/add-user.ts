// Adds an account, or sets a new name and password for an existing email, which signs out its sessions:
// `pnpm add-user` for the local database, `pnpm add-user --remote` for Cloudflare's, `--self-hosted` for a self-hosted
// server's. `--admin` makes it an admin, the way back when no admin can sign in. Node runs this TypeScript directly (type stripping, Node 22.18+).
import { hashPassword } from '../worker/auth.ts'
import { minPassword } from '../worker/limits.ts'
import { runSql, targetFlag, targetNames } from './d1.ts'
import { ask } from './prompt.ts'

const target = targetFlag()
const admin = process.argv.includes('--admin')

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

console.log(`Adding an account to the ${targetNames[target]} database.`)
const email = (await ask('Email: ')).trim()
const name = (await ask('Name: ')).trim()
const password = await ask('Password: ', { hidden: true })
const again = await ask('Same password again: ', { hidden: true })

if (!/^[^\s@]+@[^\s@]+$/.test(email)) fail("That doesn't look like an email address.")
if (!name) fail('The name is required.')
if (password.length < minPassword) fail(`Use a password of at least ${minPassword} characters.`)
if (password !== again) fail("The two passwords don't match.")

// An admin with --admin, or when Tack has none yet; never made a non-admin here.
runSql(
  `INSERT INTO users (id, email, name, password_hash, is_admin) VALUES (?, ?, ?, ?, ${admin ? 1 : 0} OR NOT EXISTS (SELECT 1 FROM users WHERE is_admin = 1))
   ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash,
     is_admin = max(users.is_admin, excluded.is_admin), session_version = session_version + 1`,
  [crypto.randomUUID(), email, name, await hashPassword(password)],
  target,
)
console.log(`${email} can sign in now${admin ? ', as an admin' : ''}.`)
