// Compresses what the self-hosted server answers, as Cloudflare does in front of the Worker. Text only: pictures and
// woff2 are compressed already, and an event stream would sit in the compressor instead of reaching the client.
// BREACH (guessing a secret from how small it compresses beside a guess) finds nothing here: a page on another site can't
// ask as someone signed in (the cookie is SameSite=Strict), and no answer repeats a secret, since tokens show once.
import { once } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { brotliCompress, constants, createBrotliCompress, createGzip, gzip } from 'node:zlib'

type Encoding = 'br' | 'gzip'

const compressible = /^(text\/(?!event-stream)|application\/(manifest\+)?json|image\/svg)/

// Below this the answer fits in one packet either way.
const worthwhile = 1024

// Which encoding an Accept-Encoding header asks for: the one it weighs most, br when they tie, none when it takes
// neither or would rather have the text as it is.
export function encodingFor(accept = ''): Encoding | undefined {
  const weights = new Map(
    accept
      .toLowerCase()
      .split(',')
      .map((part) => {
        const [name, ...parameters] = part.split(';').map((piece) => piece.trim())
        const q = parameters.find((parameter) => parameter.startsWith('q='))
        return [name!, q ? Number(q.slice(2)) : 1]
      }),
  )
  const weight = (name: Encoding) => weights.get(name) ?? weights.get('*') ?? 0
  const best = weight('gzip') > weight('br') ? 'gzip' : 'br'
  return weight(best) > 0 && weight(best) >= (weights.get('identity') ?? 0) ? best : undefined
}

// Brotli's quality 1 and gzip's level 1 for what's made per request: on the issue list, quality 4 takes about three
// times the CPU to send 15% less. The buffer lets the compressor run ahead of a slow client, which then holds up to
// 16 MB of compressed answer and not the whole plain one: 50 stalled on a 36 MB list kept 1.9 GB, now 0.16.
const ahead = { chunkSize: 65_536, readableHighWaterMark: 16 * 1024 * 1024 }
const quick = {
  br: () => createBrotliCompress({ ...ahead, params: { [constants.BROTLI_PARAM_QUALITY]: 1 } }),
  gzip: () => createGzip({ ...ahead, level: 1 }),
}

// For what's compressed once: quality 11 sends 7% less than 8, but takes over a second on the largest script, which
// the first visitor after a restart would wait for.
const small = {
  br: (bytes: Buffer) => promisify(brotliCompress)(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 8 } }),
  gzip: (bytes: Buffer) => promisify(gzip)(bytes, { level: 9 }),
}

// The compressed files, by encoding and name. It holds at most the build's scripts and styles, about 1.5 MB.
const kept = new Map<string, Promise<Buffer>>()

function compressOnce(name: string, encoding: Encoding, bytes: () => Promise<ArrayBuffer>) {
  const key = `${encoding} ${name}`
  let compressed = kept.get(key)
  if (!compressed) {
    compressed = bytes().then((buffer) => small[encoding](Buffer.from(buffer)))
    kept.set(key, compressed)
    compressed.catch(() => kept.delete(key))
  }
  return compressed
}

// Sends a response, compressed when that helps. forever: a name whose body never changes, so it's compressed once.
export async function send(req: IncomingMessage, res: ServerResponse, response: Response, forever?: string) {
  res.statusCode = response.status
  for (const [name, value] of response.headers) if (name !== 'set-cookie') res.setHeader(name, value)
  if (response.headers.getSetCookie().length > 0) res.setHeader('set-cookie', response.headers.getSetCookie())

  const text = compressible.test(response.headers.get('content-type') ?? '') && !response.headers.has('content-encoding')
  // Also on what goes out plain, so a cache in between never hands one client's encoding to another.
  if (text) res.appendHeader('vary', 'accept-encoding')
  if (!response.body || req.method === 'HEAD') return void res.end()

  const encoding = text && response.status !== 206 ? encodingFor(req.headers['accept-encoding'] as string | undefined) : undefined
  if (encoding && forever) {
    const compressed = await compressOnce(forever, encoding, () => response.arrayBuffer())
    res.setHeader('content-encoding', encoding)
    res.setHeader('content-length', compressed.length)
    return void res.end(compressed)
  }

  const body = Readable.fromWeb(response.body as never)
  if (encoding) {
    // The Worker's JSON comes as one chunk, so the first one tells a small answer.
    await once(body, 'readable')
    const first = body.read() as Buffer | null
    if (first) body.unshift(first)
    if (first && first.length >= worthwhile) {
      res.setHeader('content-encoding', encoding)
      res.removeHeader('content-length')
      return pipeline(body, quick[encoding](), res)
    }
  }
  await pipeline(body, res)
}
