/*
This oracle owns the Worker's promise about issue request bodies: every body that
`POST /api/issues` or `PATCH /api/issues/:number` receives is either turned into
the columns the database stores, or refused with a message naming the field. It
owns `worker/issue-input.ts#parseNewIssue` and `worker/issue-input.ts#parseIssuePatch`.

```ts
parseNewIssue({ title: '  Fix it  ', status: 'todo', priority: 'high' })
// → ok, { title: 'Fix it', description: '', status: 'todo', priority: 'high', assigneeId: null, parentNumber: null }
parseNewIssue({ title: 'Fix it', status: 'todo', priority: 'high', labels: [' Bug', 'Bug'], documents: [2, 2] })
// → ok, { ...the same, labels: ['Bug'], documents: [2] }: kept, as a patch keeps them
parseNewIssue({ title: 'Fix it', status: 'todo' }) // → refused: title, status and priority are required
parseIssuePatch({ assigneeId: null, number: 99 }) // → ok, { assigneeId: null }: unknown fields are ignored
parseIssuePatch({ parentNumber: 0 }) // → refused: an issue number is a whole number from 1
parseIssuePatch({ number: 99 }) // → refused: Nothing to update
parseIssuePatch({ title: ' ' + 'x'.repeat(200) }) // → ok: the limit is on the stored, trimmed title
parseIssuePatch({ title: '😀'.repeat(200) }) // → ok: an emoji is one character
parseIssuePatch({ title: '\u200B' }) // → refused: nothing to see
```

Nick (GitHub Reuzehagel) decided five questions on 2026-12-11: the 200 limit is
on the title as stored (trimmed); title and description limits count code
points, as people and SQLite's length() do; a title with nothing to see (spaces,
control, format and default-ignorable characters only) is refused like a blank
one; a new issue keeps the labels and documents its body names, as a patch
does, rather than checking them and dropping them; and an issue's parent,
`parentNumber`, is null or a whole number from 1.

Three parts decide each answer. The body gate: anything that is not a plain JSON
object is refused. The field rules: a field that is present must be valid, and an
absent one says nothing. The fill: a new issue needs title, status and priority,
gets an empty description, no assignee and no parent, and keeps any labels and
documents; a patch needs one known field.

For every JSON body, `parseNewIssue` returns one of the outcomes the field rules,
the body gate and the fill allow, and never throws. For every JSON body,
`parseIssuePatch` returns one of the outcomes the field rules and the body gate
allow, holding exactly the known fields that were present, and never throws. The
rules come from `worker/issue-input.ts` ("Unknown fields are ignored; a field that
is present must be valid"), its error messages, `worker/issue-input.test.ts`
("rejects values the database would refuse"), the CHECKs in
`migrations/0003_in_review_status.sql`, and AGENTS.md ("`worker/issue-input.ts`
validates every body"). A refused body owes the message of one of its invalid
fields; which one is not stated, so any of them is allowed.

The model reads the history's fields, never the parsed object, and predicts the
set of allowed outcomes. The driver builds the request text the way a client
would, parses it with `JSON.parse` as `request.json()` does (text that is not
JSON becomes `undefined`, as in `readJson`), calls production, and records the
result or the thrown error. The check passes when the result is in the set.

Limits. The 64-unit limit on `assigneeId`, and an empty
`assigneeId` being refused, come only from the code. Whether `assigneeId` names a
user, and whether `parentNumber` names an issue other than the issue itself and
its own sub-issues, are checked by the Worker after parsing, not here. Duplicate
keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseIssuePatch, parseNewIssue } from './issue-input'

type Json = string | number | boolean | null | Array<string | number>
// undefined: the key is absent from the body
type Slot = Json | undefined
type ObjectBody = {
  kind: 'object'
  title: Slot
  description: Slot
  status: Slot
  priority: Slot
  assigneeId: Slot
  labels: Slot
  documents: Slot
  parentNumber: Slot
  extra: string | undefined
}
// value undefined: the request text is not JSON at all
type OtherBody = { kind: 'other'; value: Json | undefined }
type History = ObjectBody | OtherBody

const FIELDS = ['title', 'description', 'status', 'priority', 'assigneeId', 'labels', 'documents', 'parentNumber'] as const
type Field = (typeof FIELDS)[number]

// From migrations/0003_in_review_status.sql, not from production.
const STATUSES = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled']
const PRIORITIES = ['none', 'urgent', 'high', 'medium', 'low']

const ERR = {
  body: 'Body must be a JSON object',
  title: 'title must be a non-empty string',
  titleLength: 'title must be at most 200 characters',
  description: 'description must be a string',
  descriptionLength: 'description must be at most 10000 characters',
  status: `status must be one of ${STATUSES.join(', ')}`,
  priority: `priority must be one of ${PRIORITIES.join(', ')}`,
  assigneeId: 'assigneeId must be a string or null',
  labels: 'labels must be a list of up to 20 label names',
  documents: 'documents must be a list of up to 20 document ids',
  parentNumber: 'parentNumber must be an issue number or null',
  required: 'title, status and priority are required',
  nothing: 'Nothing to update',
}

// Boundary strings: each limit at, under and over, padded, astral, blank and invisible.
const edgeStrings = [
  '', ' ', '\t', '\n', ' ', '​', 'ㅤ', '\u0085', '\ud800', 'a', '  Fix it  ', 'Todo', 'archived', 'ada', '  ada',
  'x'.repeat(199), 'x'.repeat(200), 'x'.repeat(201), ' ' + 'x'.repeat(200), 'x'.repeat(200) + '\n', ' ' + 'x'.repeat(199),
  '😀'.repeat(100), '😀'.repeat(101), '😀'.repeat(200), '😀'.repeat(201), '\u00AD', '\uFE0F', ' \u200B ', 'x'.repeat(64), 'x'.repeat(65), '😀'.repeat(33),
  'x'.repeat(10_000), 'x'.repeat(10_001), '😀'.repeat(5_000), '😀'.repeat(5_001),
]
const jsonValue: fc.Arbitrary<Json> = fc.oneof(
  { arbitrary: fc.constantFrom(...STATUSES, ...PRIORITIES), weight: 3 },
  { arbitrary: fc.constantFrom(...edgeStrings), weight: 3 },
  { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
  { arbitrary: fc.constantFrom<Json>(null, true, false, 0, 42, -1.5), weight: 1 },
  { arbitrary: fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 }), weight: 1 },
)
const slot = fc.option(jsonValue, { nil: undefined, freq: 4 })
// Label names at, under and over the 40 limit, padded, repeated, blank, invisible and not text.
const labelList = fc.array(
  fc.oneof(
    fc.constantFrom<string | number>('Bug', ' Bug ', 'Design', '', ' ', '\u200B', ' \u200B ', 'x'.repeat(40), 'x'.repeat(41), '😀'.repeat(40), '😀'.repeat(41), 42),
    fc.string({ maxLength: 3 }),
  ),
  { maxLength: 21 },
)
// Document ids: positive integers, and the near misses around them.
const documentList = fc.array(fc.oneof(fc.constantFrom<string | number>(0, -1, 1.5, '1'), fc.integer({ min: 1, max: 30 })), { maxLength: 21 })
const documentSlot = fc.option(fc.oneof(documentList, jsonValue), { nil: undefined, freq: 4 })
// Parent numbers: none, whole numbers from 1, and the near misses around them.
const parentSlot = fc.option(fc.oneof(fc.constantFrom<Json>(null, 0, -1, 1.5, '1'), fc.integer({ min: 1, max: 30 }), jsonValue), { nil: undefined, freq: 4 })
const labelSlot = fc.option(fc.oneof(labelList, jsonValue), { nil: undefined, freq: 4 })

const arbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      title: slot,
      description: slot,
      status: slot,
      priority: slot,
      assigneeId: slot,
      labels: labelSlot,
      documents: documentSlot,
      parentNumber: parentSlot,
      // '__proto__' and 'toString' are keys a body can carry that shadow prototype names.
      extra: fc.option(fc.constantFrom('number', '__proto__', 'toString', 'id'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.oneof(fc.constantFrom<Json>(null, true, 0, 'x'), fc.array(fc.constantFrom('todo', 'x'), { maxLength: 2 })), {
        nil: undefined,
      }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<History>

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function requestText(history: History): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = FIELDS.filter((field) => history[field] !== undefined).map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

// The model.
type Outcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }
type Option = { value: unknown } | { error: string }
type Expected = { allowed: Outcome[] }

const codePoints = (text: string) => [...text].length
const within = (length: number, limit: number, errorText: string, value: unknown): Option[] => [length <= limit ? { value } : { error: errorText }]
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)

// The field rules: what each present field may become.
function fieldOptions(field: Field, raw: Json): Option[] {
  switch (field) {
    case 'title': {
      if (typeof raw !== 'string' || blank(raw.trim())) return [{ error: ERR.title }]
      // The stored title is trimmed (issue-input.test.ts: '  Fix it  ' → 'Fix it'), and the limit is on what is stored.
      return within(codePoints(raw.trim()), 200, ERR.titleLength, raw.trim())
    }
    case 'description':
      return typeof raw === 'string' ? within(codePoints(raw), 10_000, ERR.descriptionLength, raw) : [{ error: ERR.description }]
    case 'status':
      return typeof raw === 'string' && STATUSES.includes(raw) ? [{ value: raw }] : [{ error: ERR.status }]
    case 'priority':
      return typeof raw === 'string' && PRIORITIES.includes(raw) ? [{ value: raw }] : [{ error: ERR.priority }]
    case 'assigneeId':
      if (raw === null) return [{ value: null }]
      return typeof raw === 'string' && raw !== '' ? within(raw.length, 64, ERR.assigneeId, raw) : [{ error: ERR.assigneeId }]
    case 'documents': {
      // Up to 20 ids, each a whole number from 1; stored once each.
      const isId = (id: unknown) => typeof id === 'number' && Number.isInteger(id) && id > 0
      if (!Array.isArray(raw) || raw.length > 20 || !raw.every(isId)) return [{ error: ERR.documents }]
      return [{ value: [...new Set(raw)] }]
    }
    case 'parentNumber':
      // Decision by Nick, 2026-12-11: no parent, or an issue number, a whole number from 1.
      return raw === null || (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) ? [{ value: raw }] : [{ error: ERR.parentNumber }]
    case 'labels': {
      // Up to 20 names of 1 to 40 visible characters; stored trimmed, each name once.
      const isName = (name: unknown) => typeof name === 'string' && !blank(name.trim()) && codePoints(name.trim()) <= 40
      if (!Array.isArray(raw) || raw.length > 20 || !raw.every(isName)) return [{ error: ERR.labels }]
      return [{ value: [...new Set(raw.map((name) => String(name).trim()))] }]
    }
  }
}

// Every combination of the present fields' options.
function combinations(lists: Array<[Field, Option[]]>): Array<Array<[Field, Option]>> {
  return lists.reduce<Array<Array<[Field, Option]>>>(
    (acc, [field, options]) => acc.flatMap((prefix) => options.map((option) => [...prefix, [field, option] as [Field, Option]])),
    [[]],
  )
}

function model(call: 'new' | 'patch', history: History): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }] }
  const present = FIELDS.filter((field) => history[field] !== undefined).map((field): [Field, Option[]] => [field, fieldOptions(field, history[field] as Json)])
  const allowed: Outcome[] = []
  const add = (outcome: Outcome) => {
    if (!allowed.some((known) => differs('result', 'model', known, outcome) === undefined)) allowed.push(outcome)
  }
  for (const choice of combinations(present)) {
    const errors = choice.flatMap(([, option]) => ('error' in option ? [option.error] : []))
    const values = Object.fromEntries(choice.flatMap(([field, option]) => ('value' in option ? [[field, option.value]] : [])))
    const missing = call === 'new' && !('title' in values && 'status' in values && 'priority' in values)
    // Which invalid field a refusal names is not stated, so each is allowed; a missing required field may be named instead.
    if (errors.length > 0) {
      errors.forEach((error) => add({ ok: false, error }))
      if (call === 'new' && !(['title', 'status', 'priority'] as const).every((field) => history[field] !== undefined)) add({ ok: false, error: ERR.required })
    } else if (call === 'new') {
      add(missing ? { ok: false, error: ERR.required } : { ok: true, value: { description: '', assigneeId: null, parentNumber: null, ...values } })
    } else {
      add(choice.length === 0 ? { ok: false, error: ERR.nothing } : { ok: true, value: values })
    }
  }
  return { allowed }
}

function reached(call: 'new' | 'patch', history: History, expected: Expected): string[] {
  const states: string[] = []
  if (history.kind === 'other') states.push('not-an-object')
  if (expected.allowed.some((outcome) => outcome.ok)) states.push('accepted')
  const errors = expected.allowed.flatMap((outcome) => ('error' in outcome ? [outcome.error] : []))
  if (history.kind === 'object' && errors.some((error) => error !== ERR.required && error !== ERR.nothing)) states.push('field-invalid')
  if (errors.includes(ERR.required)) states.push('missing-required')
  if (errors.includes(ERR.nothing)) states.push('nothing-to-update')
  return call === 'new' ? states.filter((state) => state !== 'nothing-to-update') : states.filter((state) => state !== 'missing-required')
}

// The driver: the real parser, on the body a Worker would read.
function driver(call: 'new' | 'patch') {
  return (history: History, observe: (checkpoint: string, value: unknown) => void) => {
    const text = requestText(history)
    const body: unknown = text === undefined ? undefined : JSON.parse(text)
    try {
      observe('result', call === 'new' ? parseNewIssue(body) : parseIssuePatch(body))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  }
}

// The check: the observed result is one of the allowed outcomes.
function check(law: string) {
  return (_history: History, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const result = observations.find((observation) => observation.checkpoint === 'result')?.value
    if (expected.allowed.length === 1) return differs('result', law, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', law, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', law, { actual: result, expected: expected.allowed })
  }
}

const only = (fields: Partial<ObjectBody>): History => ({
  kind: 'object', title: undefined, description: undefined, status: undefined, priority: undefined, assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined, ...fields,
})
const twenty = [' Bug ', 'Bug', 'x'.repeat(40), '😀'.repeat(40), ...Array.from({ length: 16 }, (_, i) => `L${i}`)]

const withResult = (trace: ReadonlyArray<Observation>, change: (value: Outcome) => Outcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value: change(observation.value as Outcome) } : observation))

const NEW_LAW = 'new issue body'
oracleProperty({
  id: 'issue-input/new-issue',
  owns: ['worker/issue-input.ts#parseNewIssue'],
  law: {
    statement:
      'For every JSON body, parseNewIssue returns one of the outcomes allowed by the body gate, the field rules and the fill (title trimmed; description defaults to empty; assigneeId and parentNumber to null; labels and documents kept, without repeats; title, status and priority required), and never throws.',
    authority:
      "worker/issue-input.ts comment 'a field that is present must be valid' and its error messages; worker/issue-input.test.ts; Decision by Nick (GitHub Reuzehagel), 2026-12-11: the title limit is on the trimmed title, in code points; invisible titles are refused; a new issue keeps the labels and documents its body names; an issue's parentNumber is null or a whole number from 1. CHECKs in migrations/0003_in_review_status.sql; AGENTS.md 'validates every body'",
    limits:
      'Which invalid field a refusal names is open. assigneeId limits come from the code only. Whether parentNumber names an issue, other than the issue itself and its sub-issues, is checked by the Worker.',
  },
  histories: {
    arbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'field-invalid', 'missing-required', 'not-an-object'],
    constructed: [
      {
        name: 'padded title with an unknown field',
        enters: ['accepted'],
        build: (): History => ({ kind: 'object', title: '  Fix it  ', description: undefined, status: 'todo', priority: 'high', assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: 'number' }),
      },
      {
        name: 'title padded to one over the limit',
        enters: ['accepted'],
        build: (): History => ({ kind: 'object', title: 'x'.repeat(200) + '\n', description: undefined, status: 'todo', priority: 'high', assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      {
        name: 'invisible title',
        enters: ['field-invalid'],
        build: (): History => ({ kind: 'object', title: '\u200B', description: undefined, status: 'todo', priority: 'high', assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      {
        name: 'priority missing',
        enters: ['missing-required'],
        build: (): History => ({ kind: 'object', title: 'a', description: undefined, status: 'todo', priority: undefined, assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      {
        name: 'title missing',
        enters: ['missing-required'],
        build: () => only({ status: 'todo', priority: 'high' }),
      },
      {
        name: 'status the database refuses',
        enters: ['field-invalid'],
        build: (): History => ({ kind: 'object', title: 'a', description: undefined, status: 'archived', priority: 'high', assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      // A new issue keeps labels and documents as a patch does: deduplicated, the labels trimmed. An empty list is kept too.
      {
        name: 'labels and documents on a new issue',
        enters: ['accepted'],
        build: () => only({ title: 'a', status: 'todo', priority: 'high', labels: twenty, documents: [...Array.from({ length: 19 }, (_, i) => i + 1), 3] }),
      },
      { name: 'a sub-issue', enters: ['accepted'], build: () => only({ title: 'a', status: 'todo', priority: 'none', parentNumber: 3 }) },
      { name: 'a parent number as text', enters: ['field-invalid'], build: () => only({ title: 'a', status: 'todo', priority: 'none', parentNumber: '3' }) },
      { name: 'empty labels on a new issue', enters: ['accepted'], build: () => only({ title: '!', status: 'backlog', priority: 'none', labels: [] }) },
      {
        name: 'array body',
        enters: ['not-an-object'],
        build: (): History => ({ kind: 'other', value: ['todo'] }),
      },
    ],
  },
  model: (history) => model('new', history),
  reached: (history, _trace, expected) => reached('new', history, expected),
  driver: driver('new'),
  check: check(NEW_LAW),
  calibrations: [
    {
      name: 'title stored untrimmed',
      law: NEW_LAW,
      history: { constructed: 'padded title with an unknown field' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, title: '  Fix it  ' } } : value)),
    },
    {
      name: 'invisible title accepted',
      law: NEW_LAW,
      history: { constructed: 'invisible title' },
      corrupt: (trace) =>
        withResult(trace, () => ({ ok: true, value: { title: '\u200B', description: '', status: 'todo', priority: 'high', assigneeId: null } })),
    },
    {
      name: 'labels dropped from a new issue',
      law: NEW_LAW,
      history: { constructed: 'labels and documents on a new issue' },
      corrupt: (trace) =>
        withResult(trace, (value) => {
          if (!value.ok) return value
          const { labels: _, ...rest } = value.value as Record<string, unknown>
          return { ok: true, value: rest }
        }),
    },
    {
      name: 'parent dropped from a sub-issue',
      law: NEW_LAW,
      history: { constructed: 'a sub-issue' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, parentNumber: null } } : value)),
    },
    {
      name: 'missing priority accepted',
      law: NEW_LAW,
      history: { constructed: 'priority missing' },
      corrupt: (trace) =>
        withResult(trace, () => ({ ok: true, value: { title: 'a', description: '', status: 'todo', priority: 'none', assigneeId: null } })),
    },
  ],
})

const PATCH_LAW = 'issue patch body'
oracleProperty({
  id: 'issue-input/patch',
  owns: ['worker/issue-input.ts#parseIssuePatch'],
  law: {
    statement:
      'For every JSON body, parseIssuePatch returns one of the outcomes allowed by the body gate and the field rules, holding exactly the known fields that were present (title trimmed), refuses a body with no known field, and never throws.',
    authority:
      "worker/issue-input.ts comment 'Unknown fields are ignored; a field that is present must be valid' and its error messages; worker/issue-input.test.ts 'a patch keeps only known fields and needs at least one'; Decision by Nick (GitHub Reuzehagel), 2026-12-11: an issue's parentNumber is null or a whole number from 1. CHECKs in migrations/0003_in_review_status.sql",
    limits:
      'Which invalid field a refusal names is open. assigneeId limits come from the code only. Whether parentNumber names an issue, other than the issue itself and its sub-issues, is checked by the Worker.',
  },
  histories: {
    arbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'field-invalid', 'nothing-to-update', 'not-an-object'],
    constructed: [
      {
        name: 'unassign with an unknown field',
        enters: ['accepted'],
        build: (): History => ({ kind: 'object', title: undefined, description: undefined, status: undefined, priority: undefined, assigneeId: null, labels: undefined, documents: undefined, parentNumber: undefined, extra: 'number' }),
      },
      {
        name: 'only an unknown field',
        enters: ['nothing-to-update'],
        build: (): History => ({ kind: 'object', title: undefined, description: undefined, status: undefined, priority: undefined, assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: '__proto__' }),
      },
      {
        name: 'title one over the limit',
        enters: ['field-invalid'],
        build: (): History => ({ kind: 'object', title: 'x'.repeat(201), description: undefined, status: undefined, priority: undefined, assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      // Alone, so no other invalid field's message can stand in for this one.
      {
        name: 'description one over the limit',
        enters: ['field-invalid'],
        build: (): History => ({ kind: 'object', title: undefined, description: 'x'.repeat(10_001), status: undefined, priority: undefined, assigneeId: undefined, labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      {
        name: 'assignee id at the limit',
        enters: ['accepted'],
        build: (): History => ({ kind: 'object', title: undefined, description: undefined, status: undefined, priority: undefined, assigneeId: 'x'.repeat(64), labels: undefined, documents: undefined, parentNumber: undefined, extra: undefined }),
      },
      {
        name: 'null body',
        enters: ['not-an-object'],
        build: (): History => ({ kind: 'other', value: null }),
      },
      // Each label case alone, so no other field's message can stand in for it.
      { name: 'twenty labels, padded and repeated', enters: ['accepted'], build: () => only({ labels: twenty }) },
      { name: 'twenty-one labels', enters: ['field-invalid'], build: () => only({ labels: [...twenty, 'L20'] }) },
      { name: 'a label one over the limit', enters: ['field-invalid'], build: () => only({ labels: ['x'.repeat(41)] }) },
      { name: 'an invisible label', enters: ['field-invalid'], build: () => only({ labels: [' \u200B '] }) },
      { name: 'a label that is a number', enters: ['field-invalid'], build: () => only({ labels: [42] }) },
      { name: 'labels that are not a list', enters: ['field-invalid'], build: () => only({ labels: 'Bug' }) },
      { name: 'twenty documents, repeated', enters: ['accepted'], build: () => only({ documents: [...Array.from({ length: 19 }, (_, i) => i + 1), 3] }) },
      { name: 'twenty-one documents', enters: ['field-invalid'], build: () => only({ documents: Array.from({ length: 21 }, (_, i) => i + 1) }) },
      { name: 'document id zero', enters: ['field-invalid'], build: () => only({ documents: [0] }) },
      { name: 'document id with a fraction', enters: ['field-invalid'], build: () => only({ documents: [1.5] }) },
      { name: 'document id as text', enters: ['field-invalid'], build: () => only({ documents: ['1'] }) },
      { name: 'documents that are not a list', enters: ['field-invalid'], build: () => only({ documents: 42 }) },
      { name: 'move under a parent', enters: ['accepted'], build: () => only({ parentNumber: 7 }) },
      { name: 'take the parent off', enters: ['accepted'], build: () => only({ parentNumber: null }) },
      { name: 'parent number zero', enters: ['field-invalid'], build: () => only({ parentNumber: 0 }) },
      { name: 'parent number with a fraction', enters: ['field-invalid'], build: () => only({ parentNumber: 1.5 }) },
      { name: 'parent number below zero', enters: ['field-invalid'], build: () => only({ parentNumber: -1 }) },
      { name: 'assignee id one over the limit', enters: ['field-invalid'], build: () => only({ assigneeId: 'x'.repeat(65) }) },
      { name: 'empty assignee id', enters: ['field-invalid'], build: () => only({ assigneeId: '' }) },
    ],
  },
  model: (history) => model('patch', history),
  reached: (history, _trace, expected) => reached('patch', history, expected),
  driver: driver('patch'),
  check: check(PATCH_LAW),
  calibrations: [
    {
      name: 'unknown field kept',
      law: PATCH_LAW,
      history: { constructed: 'unassign with an unknown field' },
      corrupt: (trace) => withResult(trace, (value) => (value.ok ? { ok: true, value: { ...value.value, number: 99 } } : value)),
    },
    {
      name: 'labels kept twice',
      law: PATCH_LAW,
      history: { constructed: 'twenty labels, padded and repeated' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { labels: twenty } })),
    },
    {
      name: 'parent number zero accepted',
      law: PATCH_LAW,
      history: { constructed: 'parent number zero' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: { parentNumber: 0 } })),
    },
    {
      name: 'empty patch accepted',
      law: PATCH_LAW,
      history: { constructed: 'only an unknown field' },
      corrupt: (trace) => withResult(trace, () => ({ ok: true, value: {} })),
    },
  ],
})
