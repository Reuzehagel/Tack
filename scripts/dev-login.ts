// Sets up local sign-in: writes .dev.vars with a SESSION_SECRET and the GITHUB_WEBHOOK_SECRET `pnpm fake-github` signs
// with, and gives the sample user Ada a generated password, written on the file's first line (it's gitignored).
// `pnpm dev` signs in as Ada anyway; the password is for testing the login page. Run `pnpm db:seed` first, then `pnpm dev-login`.
import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { hashPassword } from '../worker/auth.ts'
import { runSql } from './d1.ts'

if (existsSync('.dev.vars') && !process.argv.includes('--force')) {
  console.error('.dev.vars already exists. Pass --force to replace it.')
  process.exit(1)
}

const random = (bytes: number) => randomBytes(bytes).toString('base64url')
const email = 'ada@tack.test'
const password = random(12)

if (
  runSql('UPDATE users SET password_hash = ?, session_version = session_version + 1 WHERE email = ?', [await hashPassword(password), email]) === 0
) {
  console.error(`No ${email} in the local database. Run pnpm db:migrate and pnpm db:seed first.`)
  process.exit(1)
}

writeFileSync(
  '.dev.vars',
  [`# Local dev account. Sign in with ${email} / ${password}`, `SESSION_SECRET=${random(32)}`, `GITHUB_WEBHOOK_SECRET=${random(32)}`, ''].join('\n'),
)
console.log('Wrote .dev.vars. The dev password is on its first line. Restart the dev server to load it.')
