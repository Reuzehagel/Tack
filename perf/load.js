// The load test (perf/README.md): k6 at a fixed arrival rate on the hot reads of a local production build, never a
// write and never production. MODE=each runs one endpoint at a time, MODE=together all of them at once, at the mix
// below. Run it through `pnpm perf load`, which signs in and names the results file.
import http from 'k6/http'

const base = __ENV.BASE || 'http://127.0.0.1:5174'
const mode = __ENV.MODE || 'each'
const seconds = Number(__ENV.SECONDS || 40)
const out = __ENV.OUT || 'perf/results/last.json'

const who = [
  { cookie: `tack_session=${__ENV.ADA_COOKIE}` },
  { cookie: `tack_session=${__ENV.GRACE_COOKIE}` },
  { authorization: `Bearer ${__ENV.AGENT_TOKEN}` },
]
const pick = (list) => list[Math.floor(Math.random() * list.length)]
const issue = () => 1 + Math.floor(Math.random() * 2000)
// The issues perf/data.sql links pull requests and commits to.
const linked = () => 1 + 5 * Math.floor(Math.random() * 400)

// Each hot read: how to make a path (many, so a cache can't win by repetition), and requests a second in each mode.
// together is the app's own mix: every open tab polls /api/issues each 15 s and the Inbox and questions each minute,
// and opening an issue reads it, its activity, pull requests and commits.
const endpoints = {
  issues: { path: () => '/api/issues', each: 4, together: 2 },
  session: { path: () => '/api/session', each: 30, together: 2 },
  inbox: { path: () => '/api/inbox', each: 30, together: 0.5 },
  questions: { path: () => pick(['/api/questions', '/api/questions?askedOf=me']), each: 30, together: 0.5 },
  issue: { path: () => `/api/issues/${issue()}`, each: 30, together: 3 },
  activity: { path: () => `/api/issues/${issue()}/activity`, each: 30, together: 3 },
  pullRequests: { path: () => `/api/issues/${linked()}/pull-requests`, each: 30, together: 3 },
  commits: { path: () => `/api/issues/${linked()}/commits`, each: 30, together: 3 },
  documents: { path: () => '/api/documents', each: 10, together: 0.5 },
  reviews: { path: () => '/api/pull-requests', each: 10, together: 0.3 },
}
const names = Object.keys(endpoints)

const scenario = (name, rate, startTime) => ({
  executor: 'constant-arrival-rate',
  // Fractions of a request a second as requests a minute.
  rate: rate < 1 ? Math.round(rate * 60) : rate,
  timeUnit: rate < 1 ? '1m' : '1s',
  duration: `${seconds}s`,
  startTime,
  preAllocatedVUs: 20,
  maxVUs: 200,
  exec: 'hit',
  env: { EP: name },
  tags: { ep: name },
})

export const options = {
  discardResponseBodies: true,
  summaryTrendStats: ['p(50)', 'p(95)', 'p(99)', 'max', 'count'],
  scenarios: Object.fromEntries(
    names.map((name, index) =>
      mode === 'each'
        ? [name, scenario(name, endpoints[name].each, `${index * (seconds + 3)}s`)]
        : [name, scenario(name, endpoints[name].together, '0s')],
    ),
  ),
  // A threshold per endpoint makes k6 keep that endpoint's own numbers for the summary; none of them can fail.
  thresholds: Object.fromEntries(
    names.flatMap((name) => [
      [`http_req_duration{ep:${name}}`, ['max>=0']],
      [`http_req_failed{ep:${name}}`, ['rate>=0']],
    ]),
  ),
}

export function hit() {
  const name = __ENV.EP
  http.get(base + endpoints[name].path(), { headers: pick(who), tags: { ep: name } })
}

export function handleSummary(data) {
  const rows = names.map((name) => {
    const duration = data.metrics[`http_req_duration{ep:${name}}`]?.values ?? {}
    const failed = data.metrics[`http_req_failed{ep:${name}}`]?.values ?? {}
    const ms = (value) => Math.round((value ?? 0) * 10) / 10
    return {
      ep: name,
      n: duration.count ?? 0,
      p50: ms(duration['p(50)']),
      p95: ms(duration['p(95)']),
      p99: ms(duration['p(99)']),
      max: ms(duration.max),
      errors: failed.rate ?? 0,
    }
  })
  const dropped = data.metrics.dropped_iterations?.values.count ?? 0
  const table = [
    `${mode}, ${seconds} s per scenario, ${dropped} dropped iterations`,
    'endpoint        n     p50     p95     p99     max  errors',
    ...rows.map((row) =>
      [
        row.ep.padEnd(12),
        String(row.n).padStart(5),
        ...[row.p50, row.p95, row.p99, row.max].map((v) => String(v).padStart(7)),
        `${(row.errors * 100).toFixed(1)}%`.padStart(7),
      ].join(' '),
    ),
  ].join('\n')
  return { stdout: `${table}\n`, [out]: JSON.stringify({ mode, seconds, dropped, rows }, null, 1) }
}
