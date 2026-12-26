import { randomBytes } from 'node:crypto'
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { brotliDecompressSync, gunzipSync } from 'node:zlib'
import { expect, onTestFinished, test } from 'vitest'
import { encodingFor, send } from './compress'

const long = JSON.stringify(Array.from({ length: 5000 }, (_, number) => ({ number, title: `Issue ${number}` })))
const json = (body: string, headers = {}) => new Response(body, { headers: { 'content-type': 'application/json', ...headers } })

// A server that answers every request with what `answer` makes, and a way to ask it.
async function serve(answer: () => Response, forever?: string) {
  const server = createServer((req, res) => void send(req, res, answer(), forever).catch(() => res.destroy()))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => {
    server.close()
    server.closeAllConnections()
  })
  const { port } = server.address() as AddressInfo
  const ask = (accept?: string, method = 'GET') =>
    new Promise<{ status: number; headers: IncomingHttpHeaders; bytes: Buffer }>((resolve, reject) => {
      httpRequest({ port, host: '127.0.0.1', method, headers: accept === undefined ? {} : { 'accept-encoding': accept } }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, bytes: Buffer.concat(chunks) }))
      })
        .on('error', reject)
        .end()
    })
  return { port, ask }
}

test.each([
  [undefined, undefined],
  ['', undefined],
  ['gzip, deflate, br, zstd', 'br'],
  ['gzip', 'gzip'],
  ['GZIP;Q=0.5', 'gzip'],
  ['br;q=0, gzip', 'gzip'],
  ['br;q=0.2, gzip;q=0.8', 'gzip'],
  ['br ; q=0.8 , gzip ; q=0.8', 'br'],
  ['*', 'br'],
  ['*;q=0', undefined],
  ['br;q=0, *', 'gzip'],
  ['br;q=0, gzip;q=0', undefined],
  ['identity', undefined],
  ['identity;q=1, br;q=0.5', undefined],
  ['deflate, zstd', undefined],
  ['brotli, br;q=nonsense', undefined],
])('Accept-Encoding %j picks %j', (accept, encoding) => {
  expect(encodingFor(accept)).toBe(encoding)
})

test('a long answer goes out compressed, or plain to a client that takes neither', async () => {
  const { ask } = await serve(() => json(long, { 'content-length': String(long.length) }))
  const br = await ask('gzip, br')
  expect(br.headers).toMatchObject({ 'content-encoding': 'br', vary: 'accept-encoding', 'content-type': 'application/json' })
  // The plain body's length would cut the compressed one short.
  expect(br.headers['content-length']).toBeUndefined()
  expect(br.bytes.length).toBeLessThan(long.length / 4)
  expect(brotliDecompressSync(br.bytes).toString()).toBe(long)
  const gzip = await ask('gzip')
  expect(gzip.headers['content-encoding']).toBe('gzip')
  expect(gunzipSync(gzip.bytes).toString()).toBe(long)
  const plain = await ask()
  expect(plain.headers).toMatchObject({ vary: 'accept-encoding', 'content-length': String(long.length) })
  expect(plain.headers['content-encoding']).toBeUndefined()
  expect(plain.bytes.toString()).toBe(long)
})

test.each([
  ['a tiny answer', () => json('{"ok":true}')],
  ['an empty one', () => json('')],
  ['a picture', () => new Response(long, { headers: { 'content-type': 'image/png', etag: '"abc"' } })],
  ['a font', () => new Response(long, { headers: { 'content-type': 'font/woff2' } })],
  ['one encoded already', () => json(long, { 'content-encoding': 'zstd' })],
  ['part of a file', () => new Response(long, { status: 206, headers: { 'content-type': 'text/plain', 'content-range': 'bytes 0-9/99' } })],
  ['a 204', () => new Response(null, { status: 204 })],
  ['a 304', () => new Response(null, { status: 304, headers: { etag: '"abc"', 'content-type': 'application/json' } })],
])('%s goes out as it is', async (_, answer) => {
  const { ask } = await serve(answer)
  const got = await ask('br')
  const as = answer()
  expect(got.status).toBe(as.status)
  expect(got.headers['content-encoding'] ?? null).toBe(as.headers.get('content-encoding'))
  expect(got.headers.etag ?? null).toBe(as.headers.get('etag'))
  expect(got.bytes.toString()).toBe(await as.text())
})

test('HEAD answers the headers alone, uncompressed', async () => {
  const { ask } = await serve(() => json(long), 'head.js')
  const { headers, bytes } = await ask('br', 'HEAD')
  expect(headers).toMatchObject({ vary: 'accept-encoding' })
  expect(headers['content-encoding']).toBeUndefined()
  expect(bytes).toHaveLength(0)
})

test('a file that never changes is compressed once per encoding, with its length', async () => {
  let made = 0
  const { ask } = await serve(() => json(made++ === 0 ? long : 'made again'), 'index-abc.js')
  for (const { headers, bytes } of [await ask('br'), await ask('br')]) {
    expect(headers).toMatchObject({ 'content-encoding': 'br', 'content-length': String(bytes.length) })
    expect(brotliDecompressSync(bytes).toString()).toBe(long)
  }
  expect(gunzipSync((await ask('gzip')).bytes).toString()).toBe('made again')
})

test('an event stream reaches the client as it is written', async () => {
  let controller!: ReadableStreamDefaultController
  const stream = new ReadableStream({ start: (made) => void (controller = made) })
  const { port } = await serve(() => new Response(stream, { headers: { 'content-type': 'text/event-stream' } }))
  controller.enqueue(new TextEncoder().encode('data: one\n\n'))
  const first = await new Promise<string>((resolve, reject) => {
    httpRequest({ port, host: '127.0.0.1', headers: { 'accept-encoding': 'br, gzip' } }, (res) => {
      expect(res.headers['content-encoding']).toBeUndefined()
      res.once('data', (chunk) => resolve(chunk.toString()))
    })
      .on('error', reject)
      .end()
  })
  expect(first).toBe('data: one\n\n')
  controller.close()
})

test('a client that leaves mid-download stops the answer being made', async () => {
  let cancelled!: () => void
  const stopped = new Promise<void>((resolve) => (cancelled = resolve))
  let chunk = 0
  const endless = new ReadableStream({
    // Different each time, so it stays long compressed and fills the socket.
    pull: (controller) => controller.enqueue(new TextEncoder().encode(Array.from({ length: 5000 }, () => Math.random() + chunk++).join())),
    cancel: () => cancelled(),
  })
  const { port } = await serve(() => new Response(endless, { headers: { 'content-type': 'application/json' } }))
  const req = httpRequest({ port, host: '127.0.0.1', headers: { 'accept-encoding': 'br' } }, (res) => {
    expect(res.headers['content-encoding']).toBe('br')
    res.once('data', () => req.destroy())
  }).end()
  req.on('error', () => {})
  await stopped
})

test('a client that stops reading leaves only the compressed answer in memory', async () => {
  // Hex halves when compressed: 12 MB, more than the sockets take in and less than the compressor may run ahead.
  let left = 24
  let read!: () => void
  const readWhole = new Promise<void>((resolve) => (read = resolve))
  const answer = new ReadableStream({
    pull(controller) {
      if (left-- > 0) return controller.enqueue(new TextEncoder().encode(randomBytes(500_000).toString('hex')))
      controller.close()
      read()
    },
  })
  const { port } = await serve(() => new Response(answer, { headers: { 'content-type': 'application/json' } }))
  const req = httpRequest({ port, host: '127.0.0.1', headers: { 'accept-encoding': 'br' } }, (res) => res.pause()).end()
  req.on('error', () => {})
  await readWhole
  req.destroy()
})
