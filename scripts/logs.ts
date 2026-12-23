// pnpm logs <from> <to>: the live Worker's requests between two times, oldest first, as time (UTC), method, path, status
// and Worker version. Only reads: --preview keeps Cloudflare from storing the query.
// An event also holds cookies, authorization headers and addresses with codes in them, so what's printed is picked field
// by field, and an error says only what kind it was, never cf's own output.
import { spawnSync } from 'node:child_process'
import { cfBin } from './cloudflare.ts'

// The most events Cloudflare answers one query with; more is a 400.
const LIMIT = 2000

export type LogEvent = {
  timestamp: number
  $metadata: { id: string }
  $workers?: {
    event?: { request?: { method?: string; url?: string }; response?: { status?: number } }
    outcome?: string
    scriptVersion?: { id?: string }
  }
}
type Answer = { events?: { events?: LogEvent[] }; statistics?: { abr_level?: number } }

// The path without its query. What follows sign-in, join or reset is a code (/api/sign-in/<code>, and the pages and API
// of invites and password resets), and a part that is long or has unusual characters may be one pasted somewhere else.
export function safePath(url: string) {
  if (!URL.canParse(url)) return '…'
  const parts = new URL(url).pathname.split('/')
  const code = parts.findIndex((part) => /^(sign-in|join|reset)$/i.test(part)) + 1
  return parts.map((part, index) => (part && ((code && index >= code) || !/^[\w.~-]{1,24}$/.test(part)) ? '…' : part)).join('/')
}

function line({ timestamp, $workers }: LogEvent) {
  const { request, response } = $workers?.event ?? {}
  // A request with no response has how it ended instead, like canceled.
  const status = response?.status ?? $workers?.outcome ?? '?'
  const version = $workers?.scriptVersion?.id?.slice(0, 8) ?? '?'
  return [new Date(timestamp).toISOString(), (request?.method ?? '?').padEnd(6), safePath(request?.url ?? ''), status, version].join('  ')
}

// What to print, and what to warn about when the list isn't every request.
export function report(answer: Answer, from: number, limit = LIMIT) {
  const events = answer.events?.events
  if (!events) throw new Error('Cloudflare’s answer holds no list of events')
  // Cloudflare can answer the same event twice.
  const unique = [...new Map(events.map((event) => [event.$metadata.id, event])).values()].toSorted((a, b) => a.timestamp - b.timestamp)
  const warnings: string[] = []
  if (events.length >= limit) {
    // One millisecond on, for others at the same time as the oldest.
    const [start, end] = [from, unique[0]!.timestamp + 1].map((time) => new Date(time).toISOString())
    warnings.push(`Cut off: this is only the newest ${limit} events Cloudflare answers at once. For the earlier ones: pnpm logs ${start} ${end}`)
  }
  if ((answer.statistics?.abr_level ?? 1) > 1) warnings.push('Sampled: Cloudflare left requests out of a range this large. Ask for a shorter one.')
  return { lines: unique.map(line), warnings }
}

// Why cf failed, from its { error: { kind, status } }, leaving out its text, which could repeat what was asked or answered.
export function failure(stderr: string) {
  const kind = /"kind":\s*"([a-z_-]{1,30})"/i.exec(stderr)?.[1]
  const status = /"status":\s*(\d{3})\b/.exec(stderr)?.[1]
  const why = [kind, status].filter(Boolean).join(' ')
  return `cf couldn’t read the logs${why && ` (${why})`}: signed in? (pnpm exec cf auth login)`
}

function query(from: number, to: number): Answer {
  const is = (key: string, value: string, operation = 'eq') => ({ key, operation, type: 'string', value })
  const filters = [
    is('$metadata.service', process.env.TACK_WORKER || 'tack'),
    // One event per request: no console lines, and not the push channel's object answering what the Worker passed on.
    is('$metadata.type', 'cf-worker-event'),
    is('$metadata.origin', 'fetch'),
    is('$workers.executionModel', 'durableObject', 'neq'),
  ]
  const options = {
    'query-id': 'tack-logs',
    view: 'events',
    limit: LIMIT,
    'timeframe-from': from,
    'timeframe-to': to,
    'parameters-filters': JSON.stringify(filters),
  }
  const args = Object.entries(options).flatMap(([name, value]) => [`--${name}`, String(value)])
  const { status, stdout, stderr } = spawnSync(process.execPath, [cfBin, 'o11y', 'telemetry', 'query', '--preview', ...args], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (status !== 0) throw new Error(failure(stderr ?? ''))
  try {
    // cf can print a line before its JSON.
    return JSON.parse(stdout.slice(stdout.search(/^\{/m))) as Answer
  } catch {
    // Not the parser's message, which quotes the text.
    throw new Error('cf’s answer isn’t JSON')
  }
}

if (import.meta.main) {
  const [from = NaN, to = NaN] = process.argv.slice(2).map((time) => Date.parse(time))
  if (!(from < to)) {
    console.error('Usage: pnpm logs <from> <to>, like 2026-12-23T18:00Z 2026-12-23T18:30Z (without the Z, this computer’s time)')
    process.exit(1)
  }
  try {
    const { lines, warnings } = report(query(from, to), from)
    console.log(lines.join('\n') || 'No requests logged in that time (Cloudflare keeps them 3 days, or 7 on a paid plan)')
    for (const warning of warnings) console.error(warning)
  } catch (error) {
    console.error((error as Error).message)
    process.exit(1)
  }
}
