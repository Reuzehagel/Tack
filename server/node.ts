// Self-hosting: `pnpm build`, then `pnpm start`. The Worker as `cf build` bundles it, the same code Cloudflare runs, on
// Node with the bindings from server/platform.ts: data in $DATA_DIR (a SQLite file and an uploads folder), migrations
// applied on start, the built app served with the single-page fallback, and the upload sweep once a day.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { type IncomingMessage, createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type Duplex, Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { bucket, changes, d1, limiter, migrate, smtp } from './platform.ts'

const root = resolve(import.meta.dirname, '..')
const build = join(root, '.cloudflare/output/v1/workers/default')
if (!existsSync(join(build, 'bundle/index.js'))) {
  console.error('No build found: run `pnpm build` first.')
  process.exit(1)
}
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
  // The same limit as LOGIN_LIMIT in cloudflare.config.ts.
  LOGIN_LIMIT: limiter({ limit: 5, period: 60 }),
  SESSION_SECRET: sessionSecret(),
  GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET ?? '',
  DEV_AUTO_SIGN_IN: '',
  // Email (worker/email.ts) only with both set: the server to send through and the address it sends from.
  EMAIL: process.env.SMTP_URL ? smtp(process.env.SMTP_URL) : undefined,
  EMAIL_FROM: process.env.EMAIL_FROM ?? '',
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

// The build's _headers: what Workers Assets sends with every file, under its one rule, `/*`.
const headerLines = readFileSync(join(assets, '_headers'), 'utf8').matchAll(/^ +([\w-]+): (.+)$/gm)
const assetHeaders = Object.fromEntries([...headerLines].map(([, name, value]) => [name, value]))

// A file of the build, or index.html for any other path, as Workers Assets' single-page-application mode answers.
function asset(pathname: string) {
  let name = pathname
  try {
    name = decodeURIComponent(pathname)
  } catch {
    // Not valid percent-encoding, like /%: no file, so index.html.
  }
  let file = resolve(assets, `.${name}`)
  if (!file.startsWith(assets + sep) || !existsSync(file) || !statSync(file).isFile()) file = join(assets, 'index.html')
  const hashed = file.startsWith(join(assets, 'assets') + sep)
  return new Response(readFileSync(file), {
    headers: {
      ...assetHeaders,
      'content-type': types[extname(file)] ?? 'application/octet-stream',
      'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    },
  })
}

// Work the Worker hands ctx.waitUntil (agent webhooks) runs on after the answer, as on Workers; Node keeps the process.
// ctx.exports holds the push channel's object (changes() in server/platform.ts).
const push = changes()
const context = {
  waitUntil: (promise: Promise<unknown>) => void promise.catch((cause) => console.error('Background work failed', cause)),
  passThroughOnException() {},
  exports: push.exports,
} as unknown as ExecutionContext

function toRequest(req: IncomingMessage) {
  // Joined, not resolved against the host: `//` alone is no valid URL, and //x would name another host.
  const url = new URL(`http://${req.headers.host ?? 'localhost'}${req.url}`)
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, [value].flat().join(', '))
  // What Cloudflare sets and the Worker keys the sign-in limit on; never what the client sent.
  headers.set('cf-connecting-ip', req.socket.remoteAddress ?? 'local')
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  return new Request(url, {
    method: req.method,
    headers,
    body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream) : undefined,
    duplex: 'half',
  } as RequestInit)
}

const server = createServer(async (req, res) => {
  try {
    const request = toRequest(req)
    const url = new URL(request.url)
    const response = url.pathname.startsWith('/api/') ? await worker.fetch!(request as never, env, context) : asset(url.pathname)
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

// The push channel's WebSocket: the Worker signs the request in, and only its yes (the 204) opens the socket.
server.on('upgrade', async (req: IncomingMessage, socket: Duplex) => {
  socket.on('error', () => socket.destroy())
  try {
    const request = toRequest(req)
    const key = req.headers['sec-websocket-key']
    const response = new URL(request.url).pathname === '/api/changes' ? await worker.fetch!(request as never, env, context) : undefined
    if (response?.status === 204 && key) push.accept(socket, key)
    else socket.end(`HTTP/1.1 ${response?.status ?? 404} Refused\r\nConnection: close\r\n\r\n`)
  } catch (cause) {
    console.error(`Upgrade of ${req.url} failed`, cause)
    socket.destroy()
  }
})

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
server.listen(port, host, () => console.log(`Tack on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}, data in ${dataDir}`))
