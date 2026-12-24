// Tack on Cloudflare, with its resources found by name, so no checkout holds an account's IDs: the Worker (TACK_WORKER,
// else tack), the D1 database of the same name and the R2 bucket <worker>-uploads.
//   node scripts/cloudflare.ts deploy    creates what's missing, migrates, deploys, moves the `deployed` tag, checks
//                                        /api/health and the login page (the last steps of `pnpm run deploy`)
//   node scripts/cloudflare.ts migrate   applies migrations/ to Cloudflare's database (pnpm db:migrate:remote)
//   node scripts/cloudflare.ts pending   lists the migrations it hasn't applied yet (pnpm db:pending)
// And the local database's: migrate-local applies migrations/ (pnpm db:migrate), seed-local db/seed/ (pnpm db:seed).
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { catchUp, readHold, refusal } from './deploy-hold.ts'
import { TRACKER_HOST } from './dev-port.ts'
import { LOCAL_DB } from './local-db.ts'

export const cfBin = join(dirname(createRequire(import.meta.url).resolve('cf/package.json')), 'bin', 'cf')
const workerName = process.env.TACK_WORKER || 'tack'
const bucketName = `${workerName}-uploads`

type WorkerInfo = { references: { domains: { hostname: string }[] }; subdomain: { url: string } }

function cf(args: string[], { quiet = true, env = {} as Record<string, string> } = {}) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [cfBin, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['inherit', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'],
  })
  if (error) throw error
  return { ok: status === 0, stdout: stdout ?? '', stderr: stderr ?? '' }
}

// cf's JSON answer; it can print a line before it (result_info), so it starts at the first bracket.
function cfJson<T>(args: string[]): T | undefined {
  const { ok, stdout } = cf(args)
  if (!ok) return undefined
  return JSON.parse(stdout.slice(stdout.search(/^[[{]/m))) as T
}

function must(args: string[], env?: Record<string, string>) {
  if (!cf(args, { quiet: false, env }).ok) throw new Error(`cf ${args[0]} ${args[1] ?? ''} failed (above)`)
}

export function remoteDatabaseId() {
  const databases = cfJson<{ uuid: string; name: string }[]>(['d1', 'list'])
  if (!databases) throw new Error('cf d1 list failed: signed in? (pnpm exec cf auth login)')
  return databases.find((database) => database.name === workerName)?.uuid
}

function databaseOrCreate() {
  const found = remoteDatabaseId()
  if (found) return found
  console.log(`Creating the D1 database ${workerName}`)
  const created = cfJson<{ uuid: string }>(['d1', 'create', '--name', workerName])
  if (!created) throw new Error(`cf d1 create ${workerName} failed`)
  return created.uuid
}

function bucketOrCreate() {
  const listed = cfJson<{ buckets: { name: string }[] }>(['r2', 'buckets', 'list'])
  if (listed?.buckets.some((bucket) => bucket.name === bucketName)) return
  console.log(`Creating the R2 bucket ${bucketName}`)
  must(['r2', 'buckets', 'create', '--name', bucketName])
}

function existingDatabase() {
  const id = remoteDatabaseId()
  if (!id) throw new Error(`No D1 database named ${workerName} on this account yet: pnpm run deploy creates it.`)
  return id
}

// Secrets the Worker doesn't have yet, made up: a session key, and a GitHub webhook secret nothing signs with until the
// GitHub link is set up (docs/data/github.md), where Settings → GitHub uses the app's own secret instead.
function missingSecrets(exists: boolean) {
  const have = exists ? (cfJson<{ name: string }[]>(['workers', 'secrets', 'list', '--worker', workerName]) ?? []) : []
  const names = ['SESSION_SECRET', 'GITHUB_WEBHOOK_SECRET'].filter((name) => !have.some((secret) => secret.name === name))
  return Object.fromEntries(names.map((name) => [name, randomBytes(32).toString('base64url')]))
}

async function healthy(url: string) {
  // A new workers.dev address can take a few seconds to answer.
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await fetch(`${url}/api/health`).catch(() => undefined)
    if (response?.ok) return true
    await new Promise((done) => setTimeout(done, 3000))
  }
  return false
}

function git(...args: string[]) {
  return spawnSync('git', args, { stdio: 'inherit' }).status === 0
}

async function deploy() {
  const before = cfJson<WorkerInfo>(['workers', 'get', workerName])
  // The domains the Worker already serves stay, set in the dashboard or by an earlier deploy; none means workers.dev.
  const domains = before?.references.domains.map((domain) => domain.hostname) ?? []
  // Only the tracker's own deploys: anyone else deploying a clone has the same origin, and its hold and markers aren't
  // theirs.
  if (domains.includes(TRACKER_HOST)) {
    const hold = readHold()
    if (hold) throw new Error(refusal(hold))
    catchUp()
  }

  const databaseId = databaseOrCreate()
  bucketOrCreate()
  must(['d1', 'migrations', 'apply', databaseId])

  const secrets = missingSecrets(Boolean(before))
  const folder = mkdtempSync(join(tmpdir(), 'tack-secrets-'))
  const secretsFile = join(folder, 'secrets.json')
  try {
    const extra = Object.keys(secrets).length ? ['--secrets-file', secretsFile] : []
    if (extra.length) {
      writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 })
      console.log(`Setting ${Object.keys(secrets).join(' and ')}`)
    }
    must(['deploy', ...extra], { TACK_WORKER: workerName, TACK_D1_ID: databaseId, TACK_DOMAINS: domains.join(',') })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }

  git('tag', '-f', '--create-reflog', 'deployed')
  if (!git('push', '-fq', 'origin', 'deployed')) console.warn('deploy: the deployed tag stays local (no push to origin)')

  const url = domains[0] ? `https://${domains[0]}` : cfJson<WorkerInfo>(['workers', 'get', workerName])?.subdomain.url
  if (!url || !(await healthy(url))) throw new Error(`Deployed, but ${url ?? 'its address'}/api/health doesn't answer`)
  // Before anything says it's live, the comments on issues too.
  if (spawnSync(process.execPath, ['scripts/live-page.ts', url, '--this-build'], { stdio: 'inherit' }).status !== 0) {
    throw new Error('Deployed, but its login page did not show (above). Going back a version: docs/data/rolling-back.md')
  }
  console.log(`\nTack is live at ${url}${before ? '' : ': the first visit makes your account.'}`)
  // Only the tracker's own deploys comment on its issues.
  if (domains.includes(TRACKER_HOST)) spawnSync(process.execPath, ['scripts/worker-deploy-comments.ts'], { stdio: 'inherit' })
}

if (import.meta.main) {
  const command = process.argv[2]
  try {
    if (command === 'deploy') await deploy()
    else if (command === 'migrate') must(['d1', 'migrations', 'apply', existingDatabase()])
    else if (command === 'pending') must(['d1', 'migrations', 'list', existingDatabase()])
    else if (command === 'migrate-local') must(['d1', 'migrations', 'apply', LOCAL_DB, '--local'])
    else if (command === 'seed-local') must(['d1', 'migrations', 'apply', LOCAL_DB, '--local', '--dir', 'db/seed', '--table', 'd1_seeds'])
    else {
      console.error('usage: node scripts/cloudflare.ts deploy | migrate | pending | migrate-local | seed-local')
      process.exit(2)
    }
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
