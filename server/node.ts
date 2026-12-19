// Self-hosting: `pnpm build`, then `pnpm start`. The Worker as `cf build` bundles it, the same code Cloudflare runs, on
// Node with the bindings from server/platform.ts: data in $DATA_DIR (a SQLite file and an uploads folder), migrations
// applied on start, the built app served with the single-page fallback, and the upload sweep once a day.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { registerHooks } from 'node:module'
import { bucket, d1, kv, limiter, migrate } from './platform.ts'

const root = resolve(import.meta.dirname, '..')
const build = join(root, '.cloudflare/output/v1/workers/default')
if (!existsSync(join(build, 'bundle/index.js'))) {
  console.error('No build found: run `pnpm build` first.')
  process.exit(1)
}
// The OAuth library imports WorkerEntrypoint from the Workers runtime, only to tell a class handler from an object.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'cloudflare:workers'
      ? { url: 'data:text/javascript,export class WorkerEntrypoint {}', shortCircuit: true }
      : next(specifier, context),
})
const { default: worker } = (await import(pathToFileURL(join(build, 'bundle/index.js')).href)) as { default: ExportedHandler<Env> }

const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'))
mkdirSync(dataDir, { recursive: true })

const db = new DatabaseSync(join(dataDir, 'tack.db'))
// WAL lets `pnpm add-user --self-hosted` write while the server runs.
db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000')
for (const name of migrate(db, join(root, 'migrations'))) console.log(`Applied ${name}`)

// Signs session cookies. Made once and kept with the data unless SESSION_SECRET is set; a new one signs everyone out.
function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET
  const file = join(dataDir, 'session-secret')
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64url'), { mode: 0o600 })
  return readFileSync(file, 'utf8').trim()
}

const env = {
  DB: d1(db),
  UPLOADS: bucket(join(dataDir, 'uploads')),
  OAUTH_KV: kv(db),
  // The same limit as LOGIN_LIMIT in cloudflare.config.ts.
  LOGIN_LIMIT: limiter({ limit: 5, period: 60 }),
  SESSION_SECRET: sessionSecret(),
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? '',
  DEV_AUTO_SIGN_IN: '',
} as unknown as Env

// The Cron Trigger's job: on start, then every 24 hours.
async function sweep() {
  try {
    await worker.scheduled!({ scheduledTime: Date.now(), cron: '', noRetry() {} } as ScheduledController, env, {} as ExecutionContext)
  } catch (cause) {
    console.error('The upload sweep failed', cause)
  }
}
void sweep()
setInterval(sweep, 24 * 60 * 60 * 1000)

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
}
const assets = join(build, 'assets')

// A file of the build, or index.html for any other path, as Workers Assets' single-page-application mode answers.
function asset(pathname: string) {
  let file = resolve(assets, `.${decodeURIComponent(pathname)}`)
  if (!file.startsWith(assets + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(assets, 'index.html')
  const hashed = file.startsWith(join(assets, 'assets') + sep)
  return new Response(readFileSync(file), {
    headers: {
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  })
}

// Work the Worker hands ctx.waitUntil (agent webhooks) runs on after the answer, as on Workers; Node keeps the process.
const context = {
  waitUntil: (promise: Promise<unknown>) => void promise.catch((cause) => console.error('Background work failed', cause)),
  passThroughOnException() {},
} as unknown as ExecutionContext

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, [value].flat().join(', '))
    // What Cloudflare sets and the Worker keys the sign-in limit on; never what the client sent.
    headers.set('cf-connecting-ip', req.socket.remoteAddress ?? 'local')
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const request = new Request(url, {
      method: req.method,
      headers,
      body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream) : undefined,
      duplex: 'half',
    } as RequestInit)
    const response =
      url.pathname.startsWith('/api/') || url.pathname.startsWith('/.well-known/oauth-')
        ? await worker.fetch!(request as never, env, context)
        : asset(url.pathname)
    res.statusCode = response.status
    for (const [name, value] of response.headers) if (name !== 'set-cookie') res.setHeader(name, value)
    if (response.headers.getSetCookie().length > 0) res.setHeader('set-cookie', response.headers.getSetCookie())
    if (response.body && req.method !== 'HEAD') await pipeline(Readable.fromWeb(response.body as never), res)
    else res.end()
  } catch (cause) {
    console.error(`${req.method} ${req.url} failed`, cause)
    if (!res.headersSent) res.writeHead(500).end()
    else res.destroy()
  }
})

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
server.listen(port, host, () => console.log(`Tack on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}, data in ${dataDir}`))
