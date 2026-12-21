import { readdirSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { hashPassword } from '../worker/auth'
import worker from '../worker/index'
import { changes, d1, limiter, migrate, smtp } from './platform'

const migrations = join(import.meta.dirname, '../migrations')

test('migrations apply once each', () => {
  const db = new DatabaseSync(':memory:')
  expect(migrate(db, migrations)).toEqual(readdirSync(migrations).sort())
  expect(migrate(db, migrations)).toEqual([])
})

test('the limiter allows the limit per key per window', async () => {
  const limit = limiter({ limit: 2, period: 60 })
  const tries = [0, 1, 2].map(() => limit.limit({ key: 'a' }, 0))
  expect(await Promise.all(tries)).toEqual([{ success: true }, { success: true }, { success: false }])
  expect(await limit.limit({ key: 'b' }, 0)).toEqual({ success: true })
  expect(await limit.limit({ key: 'a' }, 60_000)).toEqual({ success: true })
})

test('smtp sends the message through an SMTP server', async () => {
  // Just enough SMTP to take one message: every command is accepted, and DATA runs to the lone dot.
  let received = ''
  const server = createServer((socket) => {
    let data = false
    socket.write('220 fake\r\n')
    socket.on('data', (chunk) => {
      for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
        if (data) {
          if (line === '.') {
            data = false
            socket.write('250 queued\r\n')
          } else received += `${line}\n`
        } else if (line.startsWith('DATA')) {
          data = true
          socket.write('354 go\r\n')
        } else if (line.startsWith('QUIT')) socket.end('221 bye\r\n')
        else socket.write('250 ok\r\n')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { port } = server.address() as AddressInfo
    const sent = await smtp(`smtp://127.0.0.1:${port}`).send({
      from: { email: 'tack@tack.test', name: 'Tack' },
      to: 'new@tack.test',
      subject: 'Ada invited you to Tack',
      text: 'Pick your name and password here: https://tack.test/join/abc',
    })
    expect(sent.messageId).toEqual(expect.any(String))
    expect(received).toContain('From: Tack <tack@tack.test>')
    expect(received).toContain('To: new@tack.test')
    expect(received).toContain('Subject: Ada invited you to Tack')
    expect(received).toContain('https://tack.test/join/abc')
  } finally {
    server.close()
  }
})

test('the push channel tells an open WebSocket each write, once the Worker signed it in', async () => {
  const db = new DatabaseSync(':memory:')
  migrate(db, migrations)
  const env = { DB: d1(db), LOGIN_LIMIT: limiter({ limit: 5, period: 60 }), SESSION_SECRET: 'secret' } as unknown as Env
  db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES ('ada', 'ada@tack.test', 'Ada', ?)").run(
    await hashPassword('a long password'),
  )
  const push = changes()
  const background: Promise<unknown>[] = []
  const ctx = { waitUntil: (promise: Promise<unknown>) => background.push(promise), exports: push.exports } as unknown as ExecutionContext
  const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`http://localhost${path}`, init) as never, env, ctx)
  const login = await call('/api/login', { method: 'POST', body: JSON.stringify({ email: 'ada@tack.test', password: 'a long password' }) })
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!

  // As server/node.ts does: the Worker answers the upgrade, and only its 204 opens the socket.
  const server = createHttpServer().on('upgrade', async (req, socket) => {
    const answer = await call('/api/changes', { headers: { upgrade: 'websocket', cookie: req.headers.cookie ?? '' } })
    if (answer.status === 204) push.accept(socket, req.headers['sec-websocket-key']!)
    else socket.end(`HTTP/1.1 ${answer.status} Refused\r\n\r\n`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/api/changes`
    const signedOut = new WebSocket(url)
    expect(await new Promise((resolve) => (signedOut.onerror = () => resolve('refused')))).toBe('refused')

    const socket = new WebSocket(url, { headers: { cookie } } as never)
    const next = () => new Promise<string>((resolve) => (socket.onmessage = ({ data }) => resolve(String(data))))
    await new Promise((resolve) => (socket.onopen = resolve))
    socket.send('ping')
    expect(await next()).toBe('pong')
    const told = next()
    await call('/api/issues', {
      method: 'POST',
      headers: { cookie, 'x-tack-tab': 'tab-1' },
      body: JSON.stringify({ title: 'Pushed', status: 'todo', priority: 'none' }),
    })
    await Promise.all(background)
    expect(JSON.parse(await told)).toEqual({ tab: 'tab-1', topics: ['issues'] })
    socket.close()
  } finally {
    server.close()
  }
})
