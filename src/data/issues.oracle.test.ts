// @vitest-environment jsdom
/*
This oracle owns `updateIssue`'s promise to show a change at once and still end
up showing what the server saved, and the reload it falls back on, checked on
what `useIssues`, `useIssuesStatus`, `useLabels` and `usePeople` return and on
the requests the store sends. It owns `src/data/issues.ts#updateIssue`.

```ts
updateIssue(1, { status: 'done' }) // → TCK-4 (its key) shows done at once
updateIssue(1, { priority: 'high' }) // → sent only once the first answer is in, never beside it
updateIssue(1, { status: 'canceled' }) // → "Couldn't update TCK-4" (its key), a reload, then false, when the server refuses
// a reload that answers → the server's issues, labels, people and projects, status 'ready'
// once every request is answered → the list is the server's issues
```

Why can a change on TCK-1 that the server refuses undo a change to TCK-2 that it
saved? The refusal reloads every issue. If the server reads the issues for that
reload before TCK-2's change reaches it, but the reload's answer comes back after
TCK-2's, the reload's older copy would land last. So a reload that was on its
way while a save came back reads again before it shows anything.

Three parts decide what the list shows. The line: each issue's changes go to the
server one at a time, in the order they were made. The overlay: a change shows
as soon as it is made, before the server answers. The reload: a refused change
reloads the server's copy of everything the store holds.

For every change, the list shows it at once, on its issue only (shown at once).
For every issue, its changes reach the server once each, in the order they were
made, never two at once (in order). For every change, `updateIssue` resolves
`true` when the server saved it and `false` when it refused it, and never rejects
(result). For every refusal, one toast says "Couldn't update" and the issue's
key, as the server gave it (`WEB-2`, whatever its number), with the server's
message, and a reload answers before `updateIssue` resolves (refusal).
For every answer to a change while that issue still has later changes waiting,
the issue stays as the list showed it (no undo). Before the first load the store
is empty and "loading"; every load that answers leaves the server's issues,
labels, people and projects, and "ready" (loaded). Every load the server fails says
"Couldn't load issues" with its message and leaves the status "error" (load
failure). Once a change is saved with nothing behind it in line, the list shows
that issue as saved until the next change to it (never older). Once every
request is answered and the last load did not fail, the list shows exactly the
server's issues (settles). The sources are `docs/data.md` ("applies a change at
once, sends one issue's changes one at a time in order, and reloads from the
server if one fails"; GET /api/issues gives "every issue ... plus the labels, the
users and the projects"), the comments in `src/data/issues.ts` ("Shows the change at once; if
the server rejects it, says so and reloads the server's copy. Resolves to
whether the server saved it", "One issue's changes go to the server one at a
time, in order", "An older answer would undo changes still on their way",
"a copy of the server's issues, loaded on first use", people "Comes with the
issues"), the issue list's "Couldn't load issues. Reload to try again." for the
"error" status, a decision by Nick (GitHub Reuzehagel), 2026-12-11: once every
request is answered, the list shows the server's issues; and decisions Nick
(GitHub Reuzehagel) left to the agent, 2026-12-11: the store starts empty and
"loading", a failed load toasts and sets "error", a refused change resolves once
its reload has answered, and a saved change is never shown older.

A history makes changes to the status or priority of three loaded issues and
answers the requests in flight in any order it picks, then answers the rest. The
fake server handles a request the moment it arrives and answers when the history
says; it refuses the status "canceled" and the priority "urgent", and fails the
reloads the history names. The model replays the changes the server keeps, in
the order they were made, onto the issues it started with. The driver imports a
fresh store for every history, renders its hooks, and records the store around
every change and answer, each request with how many of that issue's changes were
in flight, each answer's body, the toasts and when each call resolved. The check
compares each law at its checkpoint.

Limits. Changes are made only after a first load that succeeds. A reload's
answer may hide changes still waiting for their turn until they are answered:
whether it may is not decided. `setRelation` and `createIssue` are not
generated.
*/
import { act, renderHook } from '@testing-library/react'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import fc from 'fast-check'
import { vi } from 'vitest'

const toasts = vi.hoisted(() => [] as { title: string; description: unknown }[])
vi.mock('@/design-system/components/toast', () => ({
  toast: (title: string, options?: { description?: unknown }) => toasts.push({ title, description: options?.description }),
}))
vi.mock('./session', () => ({ sessionExpired: () => {} }))

type Field = 'status' | 'priority'
type Change = { kind: 'change'; issue: number; field: Field; value: string }
type Answer = { kind: 'answer'; pick: number }
// failedReloads: which reloads the server fails, counting from 1 after the first load.
type History = { actions: (Change | Answer)[]; drain: number[]; failedReloads: number[] }
type Row = { number: number; status: string; priority: string }
type Expected = { refused: boolean[]; sent: Record<number, Record<string, string>[]>; server: Row[] }

const ISSUES = [1, 2, 3]
const START: Row[] = ISSUES.map((number) => ({ number, status: 'todo', priority: 'none' }))
const VALUES: Record<Field, string[]> = { status: ['todo', 'in-progress', 'done', 'canceled'], priority: ['none', 'high', 'low', 'urgent'] }
const LABELS = [{ name: 'Bug', color: 'red' }]
const PEOPLE = [{ id: 'ada', name: 'Ada Lovelace' }]
const PROJECTS = [
  { id: 1, name: 'Tack', key: 'TCK' },
  { id: 2, name: 'Website', key: 'WEB' },
]
// Each issue's project and key, as the server gives them. Keys count per project, so none is TCK-<number>.
const PROJECT_OF: Record<number, number> = { 1: 1, 2: 2, 3: 2 }
const KEYS: Record<number, string> = { 1: 'TCK-4', 2: 'WEB-1', 3: 'WEB-2' }
// What the fake server refuses or fails, and its messages. Not Worker rules: stand-ins for any refusal or outage.
const REFUSED = new Set(['canceled', 'urgent'])
const MESSAGE = 'Refused by the server'
const DOWN = 'The server is down'

const change = (issue: number, field: Field, value: string): Change => ({ kind: 'change', issue, field, value })
const answer = (pick: number): Answer => ({ kind: 'answer', pick })

const arbitrary: fc.Arbitrary<History> = fc.record({
  actions: fc.array(
    fc.oneof(
      fc.record({
        kind: fc.constant('change' as const),
        issue: fc.constantFrom(...ISSUES),
        field: fc.constant('status' as const),
        value: fc.constantFrom(...VALUES.status),
      }),
      fc.record({
        kind: fc.constant('change' as const),
        issue: fc.constantFrom(...ISSUES),
        field: fc.constant('priority' as const),
        value: fc.constantFrom(...VALUES.priority),
      }),
      fc.record({ kind: fc.constant('answer' as const), pick: fc.nat({ max: 5 }) }),
    ),
    { minLength: 1, maxLength: 12 },
  ),
  drain: fc.array(fc.nat({ max: 5 }), { minLength: 1, maxLength: 4 }),
  failedReloads: fc.array(fc.integer({ min: 1, max: 3 }), { maxLength: 2 }),
})

// The model: the server keeps every change it doesn't refuse, in the order each issue's changes were made (in order).
function model(history: History): Expected {
  const changes = history.actions.filter((action): action is Change => action.kind === 'change')
  const server = START.map((row) => ({ ...row }))
  const sent: Expected['sent'] = Object.fromEntries(ISSUES.map((n) => [n, []]))
  for (const { issue, field, value } of changes) {
    sent[issue]!.push({ [field]: value })
    if (!REFUSED.has(value)) server[issue - 1]![field] = value
  }
  return { refused: changes.map((c) => REFUSED.has(c.value)), sent, server }
}

type Request = {
  id: number
  method: string
  issue: number | null
  body: Record<string, string> | null
  ok: boolean
  rows: Row[] | null
  respond: () => void
}

async function driver(history: History, observe: (checkpoint: string, value: unknown) => void) {
  vi.resetModules()
  toasts.length = 0
  const server = START.map((row) => ({ ...row }))
  const outstanding: Request[] = []
  let ids = 0
  let loads = 0
  // The fake server: it handles each request as it arrives and answers when the history says.
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET'
    const issue = method === 'GET' ? null : Number(url.split('/').pop())
    const body = init.body ? (JSON.parse(init.body as string) as Record<string, string>) : null
    observe('send', { id: ids, method, url, body, inFlight: outstanding.filter((r) => r.method !== 'GET' && r.issue === issue).length })
    const issueJson = (row: Row) => ({
      ...row,
      title: `Issue ${row.number}`,
      description: '',
      assigneeId: null,
      parentNumber: null,
      projectId: PROJECT_OF[row.number],
      key: KEYS[row.number],
      formerKeys: [],
      labels: [],
      documents: [],
      relations: [],
    })
    // The answer as api() reads it: status, ok and a JSON body. Read in microtasks only, so a flush needs no timer.
    const reply = (status: number, data: unknown) => ({ status, ok: status < 400, json: async () => data })
    let response: ReturnType<typeof reply>
    let rows: Row[] | null = null
    if (method === 'GET' && history.failedReloads.includes(loads++)) response = reply(500, { error: DOWN })
    else if (method === 'GET') {
      rows = server.map((row) => ({ ...row }))
      response = reply(200, { issues: server.map(issueJson), labels: LABELS, users: PEOPLE, projects: PROJECTS })
    } else if (Object.values(body ?? {}).some((value) => REFUSED.has(value))) response = reply(400, { error: MESSAGE })
    else {
      const row = server.find((r) => r.number === issue)!
      Object.assign(row, body)
      rows = [{ ...row }]
      response = reply(200, issueJson(row))
    }
    return new Promise((resolve) => outstanding.push({ id: ids++, method, issue, body, ok: response.ok, rows, respond: () => resolve(response) }))
  })
  // Lets every promise the store chained run; nothing it does waits on a timer.
  const flush = () =>
    act(async () => {
      for (let tick = 0; tick < 50; tick++) await Promise.resolve()
    })

  try {
    const store = await import('./issues')
    const hook = renderHook(() => ({
      issues: store.useIssues(),
      status: store.useIssuesStatus(),
      labels: store.useLabels(),
      people: store.usePeople(),
      projects: store.useProjects(),
    }))
    const list = (): Row[] => hook.result.current.issues.map(({ number, status, priority }) => ({ number, status, priority }))
    const held = () => ({
      status: hook.result.current.status,
      labels: hook.result.current.labels,
      people: hook.result.current.people,
      projects: hook.result.current.projects,
    })
    const resolved: { call: number; value: unknown }[] = []
    let seenToasts = 0
    // What happened during a flush is recorded after the answer or change that caused it.
    const followUps = () => {
      for (; seenToasts < toasts.length; seenToasts++) observe('toast', toasts[seenToasts])
      for (const settled of resolved.splice(0)) observe('resolved', settled)
    }
    const respond = async (pick: number) => {
      const [request] = outstanding.splice(pick % outstanding.length, 1)
      const { id, method, issue, body, ok, rows } = request!
      const before = list()
      request!.respond()
      await flush()
      const loadsInFlight = outstanding.filter((r) => r.method === 'GET').length
      observe('answer', { id, method, issue, body, ok, rows, before, after: list(), held: held(), loadsInFlight })
      followUps()
    }
    observe('initial', { issues: list(), ...held() })
    await respond(0) // the first load
    const results: unknown[] = []
    for (const action of history.actions) {
      if (action.kind === 'answer') {
        if (outstanding.length > 0) await respond(action.pick)
        continue
      }
      const before = list()
      const call = results.length
      results.push('pending')
      const settle = (value: unknown) => {
        results[call] = value
        resolved.push({ call, value })
      }
      act(() => {
        store.updateIssue(action.issue, { [action.field]: action.value }).then(settle, (error: unknown) => settle({ rejected: String(error) }))
      })
      observe('change', { issue: action.issue, field: action.field, value: action.value, before, after: list() })
      await flush()
      followUps()
    }
    // Then everything still in flight is answered, in the history's order. A reload can send more.
    for (let step = 0; outstanding.length > 0; step++) {
      if (step > 200) throw new Error('more than 200 answers to settle')
      await respond(history.drain[step % history.drain.length]!)
    }
    observe('results', results)
    observe('settled', { issues: list(), status: hook.result.current.status })
    hook.unmount()
  } catch (error) {
    observe('error', String(error))
  } finally {
    vi.unstubAllGlobals()
  }
}

type Sent = { id: number; method: string; url: string; body: Record<string, string> | null; inFlight: number }
type Held = { status: string; labels: unknown; people: unknown; projects: unknown }
type Answered = {
  id: number
  method: string
  issue: number | null
  body: Record<string, string> | null
  ok: boolean
  rows: Row[] | null
  before: Row[]
  after: Row[]
  held: Held
  loadsInFlight: number
}
type Changed = { issue: number; field: Field; value: string; before: Row[]; after: Row[] }
const all = <T>(trace: ReadonlyArray<Observation>, checkpoint: string) => trace.filter((o) => o.checkpoint === checkpoint).map((o) => o.value as T)
const one = (trace: ReadonlyArray<Observation>, checkpoint: string) => trace.find((o) => o.checkpoint === checkpoint)?.value
const errorIn = (trace: ReadonlyArray<Observation>, law: string) => {
  const error = one(trace, 'error')
  return error === undefined ? undefined : violation('error', `the driver failed: ${String(error)}`, law)
}
const refusedAnswer = (a: Answered) => a.method === 'PATCH' && !a.ok
const rowOf = (rows: Row[], issue: number) => rows.find((r) => r.number === issue)

// The changes each answer to a change leaves waiting on its issue: made before that answer, not yet answered.
function waitingAfterAnswers(trace: ReadonlyArray<Observation>) {
  const made = new Map<number, number>()
  const answered = new Map<number, number>()
  const waiting: number[] = []
  for (const { checkpoint, value } of trace) {
    if (checkpoint === 'change') made.set((value as Changed).issue, (made.get((value as Changed).issue) ?? 0) + 1)
    if (checkpoint === 'answer' && (value as Answered).method === 'PATCH') {
      const issue = (value as Answered).issue!
      answered.set(issue, (answered.get(issue) ?? 0) + 1)
      waiting.push((made.get(issue) ?? 0) - answered.get(issue)!)
    }
  }
  return waiting
}

const SHOWN = 'shown at once'
const ORDER = 'in order'
const RESULT = 'result'
const REFUSAL = 'refusal'
const NO_UNDO = 'no undo'
const LOADED = 'loaded'
const LOAD_FAILURE = 'load failure'
const NEVER_OLDER = 'never older'
const SETTLES = 'settles'

const checks: Record<string, (trace: ReadonlyArray<Observation>, expected: Expected) => Verdict | undefined> = {
  [SHOWN]: (trace) => {
    for (const { issue, field, value, before, after } of all<Changed>(trace, 'change')) {
      const owed = before.map((row) => (row.number === issue ? { ...row, [field]: value } : row))
      const verdict = differs('change', SHOWN, after, owed, `${KEYS[issue]} doesn't show ${field} ${value} at once, or another issue changed`)
      if (verdict) return verdict
    }
  },
  [ORDER]: (trace, expected) => {
    const sent = all<Sent>(trace, 'send').filter((s) => s.method === 'PATCH')
    const twice = sent.find((s) => s.inFlight > 0)
    if (twice)
      return violation('send', `a change to ${twice.url} was sent while another change to it was in flight`, ORDER, {
        actual: twice,
        expected: 'none in flight',
      })
    const byIssue = Object.fromEntries(ISSUES.map((n) => [n, sent.filter((s) => s.url === `/api/issues/${n}`).map((s) => s.body)]))
    return differs('send', ORDER, byIssue, expected.sent, "an issue's changes didn't reach the server once each, in the order they were made")
  },
  [RESULT]: (trace, expected) =>
    differs(
      'results',
      RESULT,
      one(trace, 'results'),
      expected.refused.map((refused) => !refused),
      "a change didn't resolve to whether the server saved it",
    ),
  [REFUSAL]: (trace) => {
    const answers = all<Answered>(trace, 'answer')
    const owed = answers.filter(refusedAnswer).map((a) => ({ title: `Couldn't update ${KEYS[a.issue!]}`, description: MESSAGE }))
    const told = all<{ title: string }>(trace, 'toast').filter((t) => t.title.startsWith("Couldn't update"))
    const verdict = differs('toast', REFUSAL, told, owed, 'each refusal owes one toast naming its issue, with the server’s message')
    if (verdict) return verdict
    // A refused call resolves false only after a load answered since the last refusal before it.
    let reloaded = true
    for (const { checkpoint, value } of trace) {
      if (checkpoint === 'answer') reloaded = refusedAnswer(value as Answered) ? false : reloaded || (value as Answered).method === 'GET'
      if (checkpoint === 'resolved' && (value as { value: unknown }).value === false && !reloaded) {
        return violation('resolved', 'a refused change resolved before its reload answered', REFUSAL, { actual: value, expected: 'after a reload' })
      }
    }
  },
  [NO_UNDO]: (trace) => {
    const waiting = waitingAfterAnswers(trace)
    for (const [i, { issue, before, after }] of all<Answered>(trace, 'answer')
      .filter((a) => a.method === 'PATCH')
      .entries()) {
      if (waiting[i]! === 0) continue
      const verdict = differs(
        'answer',
        NO_UNDO,
        rowOf(after, issue!),
        rowOf(before, issue!),
        `an answer for ${KEYS[issue!]} replaced it while later changes were waiting`,
      )
      if (verdict) return verdict
    }
  },
  [LOADED]: (trace) => {
    const initial = differs(
      'initial',
      LOADED,
      one(trace, 'initial'),
      { issues: [], status: 'loading', labels: [], people: [], projects: [] },
      "before the first load, the store isn't empty and loading",
    )
    if (initial) return initial
    for (const a of all<Answered>(trace, 'answer')) {
      if (a.method !== 'GET' || !a.ok || a.loadsInFlight > 0) continue
      const verdict = differs(
        'answer',
        LOADED,
        { issues: a.after, ...a.held },
        { issues: a.rows, status: 'ready', labels: LABELS, people: PEOPLE, projects: PROJECTS },
        "a load answered and the store doesn't hold the server's copy",
      )
      if (verdict) return verdict
    }
  },
  [LOAD_FAILURE]: (trace) => {
    const failed = all<Answered>(trace, 'answer').filter((a) => a.method === 'GET' && !a.ok)
    const told = all<{ title: string }>(trace, 'toast').filter((t) => t.title === "Couldn't load issues")
    const verdict = differs(
      'toast',
      LOAD_FAILURE,
      told,
      failed.map(() => ({ title: "Couldn't load issues", description: DOWN })),
      'each failed load owes one toast with the server’s message',
    )
    return (
      verdict ??
      failed.map((a) => differs('answer', LOAD_FAILURE, a.held.status, 'error', "a failed load didn't leave the status 'error'")).find(Boolean)
    )
  },
  [NEVER_OLDER]: (trace) => {
    const waiting = waitingAfterAnswers(trace)
    const pinned = new Map<number, Row>()
    let patches = 0
    const older = (rows: Row[], checkpoint: string) => {
      for (const [issue, row] of pinned) {
        const verdict = differs(checkpoint, NEVER_OLDER, rowOf(rows, issue), row, `${KEYS[issue]} showed older than its last save`)
        if (verdict) return verdict
      }
    }
    for (const { checkpoint, value } of trace) {
      if (checkpoint === 'change') {
        const verdict = older((value as Changed).before, checkpoint)
        if (verdict) return verdict
        pinned.delete((value as Changed).issue)
      }
      if (checkpoint === 'answer') {
        const a = value as Answered
        const verdict = older(a.before, checkpoint)
        if (verdict) return verdict
        if (a.method === 'PATCH' && waiting[patches++] === 0 && a.ok) pinned.set(a.issue!, a.rows![0]!)
        const after = older(a.after, checkpoint)
        if (after) return after
      }
      if (checkpoint === 'settled') return older((value as { issues: Row[] }).issues, checkpoint)
    }
  },
  [SETTLES]: (trace, expected) => {
    const loads = all<Answered>(trace, 'answer').filter((a) => a.method === 'GET')
    if (!loads.at(-1)?.ok) return
    return differs(
      'settled',
      SETTLES,
      (one(trace, 'settled') as { issues: Row[] }).issues,
      expected.server,
      "once every request was answered, the list isn't the server's issues",
    )
  },
}
const check =
  (law: string) =>
  (_plan: History, trace: ReadonlyArray<Observation>, expected: Expected): Verdict =>
    errorIn(trace, law) ?? checks[law]!(trace, expected) ?? pass

// The states the laws need, read off the plan and the trace. Request ids count up in the order they were sent.
function reached(history: History, trace: ReadonlyArray<Observation>, expected: Expected) {
  const answers = all<Answered>(trace, 'answer')
  const saved = (a: Answered) => a.method === 'PATCH' && a.ok
  const states: string[] = []
  if (expected.refused.some(Boolean)) states.push('refused')
  if (waitingAfterAnswers(trace).some((n) => n > 0)) states.push('answered while waiting')
  if (answers.some((a, i) => answers.slice(i + 1).some((b) => b.id < a.id && b.issue !== a.issue))) states.push('answered out of order')
  // A reload sent before another issue's change was saved, and answered after that save's answer.
  if (answers.some((reload, i) => reload.method === 'GET' && i > 0 && answers.slice(0, i).some((a) => saved(a) && a.id > reload.id)))
    states.push('stale reload')
  if (answers.some((a) => a.method === 'GET' && !a.ok)) states.push('load failed')
  if (history.actions.some((a, i) => a.kind === 'change' && history.actions.slice(0, i).some((b) => b.kind === 'change' && b.issue === a.issue)))
    states.push('two changes to one issue')
  return states
}

const histories = {
  arbitrary,
  runs: 60,
  fixedSeeds: [20261211],
  states: ['refused', 'answered while waiting', 'answered out of order', 'stale reload', 'load failed', 'two changes to one issue'],
  constructed: [
    {
      name: 'two changes to one issue, the first answered while the second waits',
      enters: ['two changes to one issue', 'answered while waiting'],
      build: (): History => ({ actions: [change(1, 'status', 'done'), change(1, 'priority', 'high'), answer(0)], drain: [0], failedReloads: [] }),
    },
    {
      name: 'a refusal',
      enters: ['refused'],
      build: (): History => ({ actions: [change(1, 'status', 'canceled'), answer(0)], drain: [0], failedReloads: [] }),
    },
    {
      name: 'a refusal while a change waits behind it',
      enters: ['refused', 'two changes to one issue', 'answered while waiting'],
      build: (): History => ({ actions: [change(1, 'status', 'canceled'), change(1, 'priority', 'high'), answer(0)], drain: [0], failedReloads: [] }),
    },
    {
      name: 'two issues answered out of order',
      enters: ['answered out of order'],
      build: (): History => ({ actions: [change(1, 'status', 'done'), change(2, 'status', 'done'), answer(1)], drain: [0], failedReloads: [] }),
    },
    {
      name: 'a reload read before a save on another issue, answered after it',
      enters: ['refused', 'stale reload', 'answered out of order'],
      build: (): History => ({
        actions: [change(1, 'status', 'canceled'), answer(0), change(2, 'status', 'done'), answer(1)],
        drain: [0],
        failedReloads: [],
      }),
    },
    {
      name: 'a refusal whose reload fails',
      enters: ['refused', 'load failed'],
      build: (): History => ({ actions: [change(1, 'status', 'canceled'), answer(0)], drain: [0], failedReloads: [1] }),
    },
  ],
}

const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, edit: (value: never) => unknown) => {
  let done = false
  return trace.map((o) => (o.checkpoint === checkpoint && !done ? ((done = true), { ...o, value: edit(o.value as never) }) : o))
}
const base = { histories, model, reached, driver }

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/shown-at-once',
  law: {
    statement: 'For every change, the list shows it at once, on its issue only.',
    authority: "docs/data.md ('applies a change at once'); src/data/issues.ts comment on updateIssue ('Shows the change at once')",
    limits: 'Only changes made after the first load are generated.',
  },
  check: check(SHOWN),
  calibrations: [
    {
      name: 'shown late',
      law: SHOWN,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => withValue(trace, 'change', (c: Changed) => ({ ...c, after: c.before })),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/in-order',
  law: {
    statement: 'For every issue, its changes reach the server once each, in the order they were made, and never two at once.',
    authority:
      "docs/data.md ('sends one issue's changes one at a time in order'); src/data/issues.ts comment ('One issue's changes go to the server one at a time, in order')",
    limits: 'Changes to different issues may be in flight together; the order between issues is free.',
  },
  check: check(ORDER),
  calibrations: [
    {
      name: 'two in flight',
      law: ORDER,
      history: { constructed: 'two changes to one issue, the first answered while the second waits' },
      corrupt: (trace) =>
        trace.map((o) =>
          o.checkpoint === 'send' && (o.value as Sent).method === 'PATCH' ? { ...o, value: { ...(o.value as Sent), inFlight: 1 } } : o,
        ),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/result',
  law: {
    statement: 'For every change, updateIssue resolves true when the server saved it and false when it refused it, and never rejects.',
    authority: "src/data/issues.ts comment on updateIssue ('Resolves to whether the server saved it')",
    limits: 'A refusal is a 400 with a message; a network failure on a change is not generated.',
  },
  check: check(RESULT),
  calibrations: [
    {
      name: 'refusal resolves true',
      law: RESULT,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => withValue(trace, 'results', () => [true]),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/refusal',
  law: {
    statement:
      "For every refusal, one toast says \"Couldn't update\" and the issue's key as the server gave it, with the server's message, and a reload answers before updateIssue resolves false.",
    authority:
      "src/data/issues.ts comment on updateIssue ('if the server rejects it, says so and reloads the server's copy'); docs/data.md ('reloads from the server if one fails'); Decision Nick (GitHub Reuzehagel) left to the agent, 2026-12-11: a refused change resolves once its reload has answered; Decision by Nick (GitHub Reuzehagel), 2026-12-12: the toast names the issue by its project's key",
    limits: 'A reload that fails still answers.',
  },
  check: check(REFUSAL),
  calibrations: [
    { name: 'no toast', law: REFUSAL, history: { constructed: 'a refusal' }, corrupt: (trace) => trace.filter((o) => o.checkpoint !== 'toast') },
    {
      name: 'key made from the number',
      law: REFUSAL,
      history: { constructed: 'a refusal' },
      corrupt: (trace) =>
        trace.map((o) => (o.checkpoint === 'toast' ? { ...o, value: { ...(o.value as object), title: "Couldn't update TCK-1" } } : o)),
    },
    {
      name: 'resolves before the reload',
      law: REFUSAL,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => {
        const resolved = trace.find((o) => o.checkpoint === 'resolved')!
        const rest = trace.filter((o) => o !== resolved)
        const at = rest.findIndex((o) => o.checkpoint === 'answer' && refusedAnswer(o.value as Answered)) + 1
        return [...rest.slice(0, at), resolved, ...rest.slice(at)]
      },
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/no-undo',
  law: {
    statement: 'For every answer to a change while that issue still has later changes waiting, the issue stays as the list showed it.',
    authority: "src/data/issues.ts comment ('An older answer would undo changes still on their way, so only the last one in line is shown')",
    limits: "A reload's answer may hide changes still waiting until they are answered: not decided.",
  },
  check: check(NO_UNDO),
  calibrations: [
    {
      name: 'older answer shown',
      law: NO_UNDO,
      history: { constructed: 'two changes to one issue, the first answered while the second waits' },
      corrupt: (trace) =>
        trace.map((o, i) =>
          o.checkpoint === 'answer' &&
          (o.value as Answered).method === 'PATCH' &&
          i === trace.findIndex((x) => x.checkpoint === 'answer' && (x.value as Answered).method === 'PATCH')
            ? { ...o, value: { ...(o.value as Answered), after: START } }
            : o,
        ),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/loaded',
  law: {
    statement:
      "Before the first load the store holds no issues, labels, people or projects and its status is 'loading'; for every load that answers, it holds the server's issues, labels, people and projects, and its status is 'ready'.",
    authority:
      "src/data/issues.ts comments ('a copy of the server's issues, loaded on first use'; people 'Comes with the issues'); docs/data.md (GET /api/issues: 'every issue ... plus the labels, the users and the projects'); Decision Nick (GitHub Reuzehagel) left to the agent, 2026-12-11: the store starts empty and 'loading'; Decision by Nick (GitHub Reuzehagel), 2026-12-12: the projects come with the issues",
    limits: 'A load is checked once it has answered for good: a read it repeats because a save came back meanwhile is not.',
  },
  check: check(LOADED),
  calibrations: [
    {
      name: 'starts without labels',
      law: LOADED,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => withValue(trace, 'initial', (v: object) => ({ ...v, labels: null })),
    },
    {
      name: 'projects dropped',
      law: LOADED,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => withValue(trace, 'answer', (a: Answered) => ({ ...a, held: { ...a.held, projects: [] } })),
    },
    {
      name: 'still loading',
      law: LOADED,
      history: { constructed: 'a refusal' },
      corrupt: (trace) => withValue(trace, 'answer', (a: Answered) => ({ ...a, held: { ...a.held, status: 'loading' } })),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/load-failure',
  law: {
    statement: "For every load the server fails, one toast says \"Couldn't load issues\" with the server's message, and the status is 'error'.",
    authority:
      "src/components/issues/issue-list.tsx (status 'error' shows 'Couldn't load issues. Reload to try again.'); Decision Nick (GitHub Reuzehagel) left to the agent, 2026-12-11: a failed load toasts the server's message and sets 'error'",
    limits: 'Only reloads fail; the first load always answers.',
  },
  check: check(LOAD_FAILURE),
  calibrations: [
    {
      name: 'silent failure',
      law: LOAD_FAILURE,
      history: { constructed: 'a refusal whose reload fails' },
      corrupt: (trace) => trace.filter((o) => !(o.checkpoint === 'toast' && (o.value as { title: string }).title === "Couldn't load issues")),
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/never-older',
  law: {
    statement:
      'For every change the server saves with no later change to its issue waiting, the list shows that issue as saved from its answer until the next change to it.',
    authority: 'Decision Nick (GitHub Reuzehagel) left to the agent, 2026-12-11: once its save has come back, an issue is never shown older',
    limits: 'A save answered while later changes to its issue wait is not pinned: those changes show instead.',
  },
  check: check(NEVER_OLDER),
  calibrations: [
    {
      name: 'stale copy shown',
      law: NEVER_OLDER,
      history: { constructed: 'a reload read before a save on another issue, answered after it' },
      corrupt: (trace) => {
        const saved = trace.findIndex((o) => o.checkpoint === 'answer' && (o.value as Answered).method === 'PATCH' && (o.value as Answered).ok)
        return trace.map((o, i) => (i > saved && o.checkpoint === 'answer' ? { ...o, value: { ...(o.value as Answered), after: START } } : o))
      },
    },
  ],
})

oracleProperty({
  ...base,
  owns: ['src/data/issues.ts#updateIssue'],
  id: 'issues/settles',
  law: {
    statement: "For every history, once every request has been answered and the last load did not fail, the list shows exactly the server's issues.",
    authority: 'Decision by Nick (GitHub Reuzehagel), 2026-12-11: once every request is answered, the list shows the server’s issues',
    limits: "Checked once everything is answered, not in between. After a failed load the list is not promised: the status is 'error'.",
  },
  check: check(SETTLES),
  calibrations: [
    {
      name: 'settles stale',
      law: SETTLES,
      history: { constructed: 'two issues answered out of order' },
      corrupt: (trace) => withValue(trace, 'settled', (s: object) => ({ ...s, issues: START })),
    },
  ],
})
