/*
This oracle owns how two issues relate: the type a `PUT` on a relation may name,
the one row `issue_relations` stores for a pair, and how that row reads back
from each issue. It owns `parseRelation`, `relationRow`, `relationsOf` and
`inverse` in `worker/relations.ts`.

```ts
parseRelation({ type: 'blocked-by' }) // → ok, 'blocked-by'
parseRelation({ type: 'duplicate' }) // → refused: that is the stored kind, not a type
relationRow(3, 'blocked-by', 7) // → { issueNumber: 7, relatedNumber: 3, kind: 'blocks' }: stored as 7 blocks 3
relationsOf([relationRow(3, 'duplicate-of', 7)], 7) // → [{ type: 'duplicated-by', number: 3 }]
relationsOf([relationRow(3, 'blocks', 7)], 5) // → []
```

Why is "3 is blocked by 7" stored as 7 blocks 3? `issue_relations` holds each
pair once, in the direction of blocks, duplicate and related, so that "3 blocks
7" and "7 is blocked by 3" can never both be stored and disagree. Two of the
five types only exist as readings of a row from its other end.

Three parts decide the answers. The type: one of blocks, blocked-by, related,
duplicate-of and duplicated-by, as it reads from the issue it is set on. The
other end: what a type reads as from the other issue (blocks and blocked-by,
duplicate-of and duplicated-by, related both ways). The row: issue_number
blocks, or is a duplicate of, related_number, or relates to it.

For every JSON body, `parseRelation` accepts exactly a plain object whose `type`
is one of the five, spelled exactly, returns it, ignores other fields, refuses
the rest with "type must be one of …", and never throws. For every two different
issues a and b and every type t, `relationRow(a, t, b)` is a row the 0012 CHECKs
accept over the pair {a, b}, in the stored direction (either direction for
related), and through `relationsOf` it reads as t to b from a, as t's other end
to a from b, and as nothing from any other issue; `inverse` is the other end.
For every set of rows the 0012 constraints allow and every issue n,
`relationsOf` returns one entry per row that names n, as it reads from n, in any
order. The sources are `worker/relations.ts` ("'blocked-by' and 'duplicated-by'
are those rows read from the other end"), `migrations/0012` ("stored once:
issue_number blocks related_number ('blocks'), is a duplicate of it
('duplicate')", "'related', which reads the same both ways"),
`worker/relations.test.ts`, `worker/routes/issues.ts` (the PUT reads the type "as it
reads from the first"; the activity records the other end on the other issue),
and a decision by Nick (GitHub Reuzehagel), 2026-12-11: extra fields in a
relation body are ignored.

The model holds the other end as its own table and the stored direction from
0012's comment, never production's. Histories are bodies (types, near misses,
stored kinds, prototype names, other JSON), pairs of different issues with a
type, and sets of rows with one per pair and no self-relation, as the CHECKs
and the unique pair index allow. The driver calls the real functions and
records their results; the check compares them, the rows of a set as a
multiset.

Limits. Self-relations are not generated: the Worker refuses them before
relationRow (worker/routes/issues.ts), and the CHECK forbids them. Rows whose kind the CHECK
forbids are not generated. Duplicate keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { inverse, parseRelation, relationRow, relationsOf, type RelationRow, type RelationType } from './relations'

// From migrations/0012 and docs/data.md, not from production.
const TYPES: RelationType[] = ['blocks', 'blocked-by', 'related', 'duplicate-of', 'duplicated-by']
const OTHER_END: Record<RelationType, RelationType> = {
  blocks: 'blocked-by',
  'blocked-by': 'blocks',
  related: 'related',
  'duplicate-of': 'duplicated-by',
  'duplicated-by': 'duplicate-of',
}
// A stored row's kind, as it reads from its issue_number.
const KIND_READS: Record<RelationRow['kind'], RelationType> = { blocks: 'blocks', duplicate: 'duplicate-of', related: 'related' }
const KINDS = Object.keys(KIND_READS) as RelationRow['kind'][]
const ERR = `type must be one of ${TYPES.join(', ')}`

const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === checkpoint ? { ...observation, value } : observation))
const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value

type Json = string | number | boolean | null | string[]
type BodyHistory = { kind: 'object'; type: Json | undefined; extra: string | undefined } | { kind: 'other'; value: Json | undefined }
const bodyArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      type: fc.option(
        fc.oneof(
          { arbitrary: fc.constantFrom<Json>(...TYPES), weight: 4 },
          { arbitrary: fc.constantFrom<Json>('duplicate', 'Blocks', ' blocks', 'parent', 'toString', 'constructor', null, ['blocks'], 3), weight: 2 },
          { arbitrary: fc.string({ maxLength: 4 }), weight: 1 },
        ),
        { nil: undefined, freq: 8 },
      ),
      extra: fc.option(fc.constantFrom('number', '__proto__', 'constructor'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.constantFrom<Json>(null, 'blocks', 42, ['blocks']), { nil: undefined }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<BodyHistory>
function bodyText(history: BodyHistory): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = history.type === undefined ? [] : [`"type":${JSON.stringify(history.type)}`]
  if (history.extra !== undefined)
    entries.push(history.extra === '__proto__' ? '"__proto__":{"type":"blocks"}' : `${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}
type BodyOutcome = { ok: true; value: RelationType } | { ok: false; error: string }
function bodyModel(history: BodyHistory): { outcome: BodyOutcome; states: string[] } {
  const type = history.kind === 'object' ? history.type : undefined
  if (typeof type === 'string' && (TYPES as string[]).includes(type))
    return {
      outcome: { ok: true, value: type as RelationType },
      states: history.kind === 'object' && history.extra !== undefined ? ['accepted', 'extra-field'] : ['accepted'],
    }
  return { outcome: { ok: false, error: ERR }, states: [history.kind === 'object' ? 'refused' : 'not-an-object'] }
}

const BODY_LAW = 'relation body'
oracleProperty({
  id: 'relations/body',
  owns: ['worker/relations.ts#parseRelation'],
  law: {
    statement:
      'For every JSON body, parseRelation accepts exactly a plain object whose type is one of the five relation types, spelled exactly, returns it, ignores other fields, refuses the rest with "type must be one of …", and never throws.',
    authority:
      "worker/relations.test.ts 'a relation body names one of the types'; worker/index.ts (PUT a relation 'with the type as it reads from the first'); worker/relations.ts; Decision by Nick (GitHub Reuzehagel), 2026-12-11: extra fields in a relation body are ignored",
    limits: 'Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: bodyArbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: ['accepted', 'extra-field', 'refused', 'not-an-object'],
    constructed: [
      { name: 'blocked-by', enters: ['accepted'], build: (): BodyHistory => ({ kind: 'object', type: 'blocked-by', extra: undefined }) },
      {
        name: 'related with an extra field',
        enters: ['accepted', 'extra-field'],
        build: (): BodyHistory => ({ kind: 'object', type: 'related', extra: 'number' }),
      },
      { name: 'the stored kind', enters: ['refused'], build: (): BodyHistory => ({ kind: 'object', type: 'duplicate', extra: undefined }) },
      { name: 'a capital', enters: ['refused'], build: (): BodyHistory => ({ kind: 'object', type: 'Blocks', extra: undefined }) },
      { name: 'a prototype name', enters: ['refused'], build: (): BodyHistory => ({ kind: 'object', type: 'toString', extra: undefined }) },
      { name: 'a type only in __proto__', enters: ['refused'], build: (): BodyHistory => ({ kind: 'object', type: undefined, extra: '__proto__' }) },
      { name: 'a bare string', enters: ['not-an-object'], build: (): BodyHistory => ({ kind: 'other', value: 'blocks' }) },
    ],
  },
  model: (history) => ({ allowed: bodyModel(history).outcome, states: bodyModel(history).states }),
  reached: (_history, _trace, expected) => expected.states,
  driver: (history, observe) => {
    const text = bodyText(history)
    try {
      observe('result', parseRelation(text === undefined ? undefined : JSON.parse(text)))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  },
  check: (_history, observations, expected): Verdict => differs('result', BODY_LAW, observed(observations, 'result'), expected.allowed) ?? pass,
  calibrations: [
    {
      name: 'stored kind accepted',
      law: BODY_LAW,
      history: { constructed: 'the stored kind' },
      corrupt: (trace) => withValue(trace, 'result', { ok: true, value: 'duplicate' }),
    },
    {
      name: 'extra field refused',
      law: BODY_LAW,
      history: { constructed: 'related with an extra field' },
      corrupt: (trace) => withValue(trace, 'result', { ok: false, error: ERR }),
    },
  ],
})

// One relation between two different issues: a, a type, and b = a + offset (so never a itself).
type PairHistory = { a: number; offset: number; type: RelationType; other: number }
const pairArbitrary: fc.Arbitrary<PairHistory> = fc.record({
  a: fc.integer({ min: 1, max: 40 }),
  offset: fc.integer({ min: 1, max: 40 }),
  type: fc.constantFrom(...TYPES),
  other: fc.integer({ min: 1, max: 3 }),
})
type Pair = { a: number; b: number; type: RelationType; c: number }
// c is an issue that is neither a nor b.
const resolvePair = (history: PairHistory): Pair => ({
  a: history.a,
  b: history.a + history.offset,
  type: history.type,
  c: history.a + history.offset + history.other,
})

const READS_LAW = 'a relation reads back from both issues'
oracleProperty({
  id: 'relations/reads-back',
  owns: ['worker/relations.ts#relationsOf', 'worker/relations.ts#relationRow', 'worker/relations.ts#inverse'],
  law: {
    statement:
      "For every two different issues a and b and every type t, relationRow(a, t, b) read through relationsOf reads as t to b from a, as t's other end to a from b, and as nothing from any other issue; inverse[t] is t's other end.",
    authority:
      "worker/relations.test.ts 'every relation reads back the same from its issue, and inverted from the other one'; worker/relations.ts (blocked-by and duplicated-by are rows read from the other end); migrations/0012 ('related', which reads the same both ways); worker/index.ts (the other issue's activity records inverse[t])",
    limits: 'Self-relations are not generated: the Worker refuses them first.',
  },
  histories: {
    arbitrary: pairArbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: TYPES,
    constructed: TYPES.map((type) => ({ name: `3 ${type} 7`, enters: [type], build: (): PairHistory => ({ a: 3, offset: 4, type, other: 1 }) })),
  },
  resolve: resolvePair,
  model: (pair) => ({
    fromA: [{ type: pair.type, number: pair.b }],
    fromB: [{ type: OTHER_END[pair.type], number: pair.a }],
    fromOther: [],
    inverse: OTHER_END[pair.type],
    states: [pair.type],
  }),
  reached: (_pair, _trace, expected) => expected.states,
  driver: (pair, observe) => {
    try {
      const rows = [relationRow(pair.a, pair.type, pair.b)]
      observe('fromA', relationsOf(rows, pair.a))
      observe('fromB', relationsOf(rows, pair.b))
      observe('fromOther', relationsOf(rows, pair.c))
      observe('inverse', inverse[pair.type])
    } catch (error) {
      observe('fromA', { threw: String(error) })
    }
  },
  check: (_pair, observations, expected): Verdict =>
    differs('fromA', READS_LAW, observed(observations, 'fromA'), expected.fromA) ??
    differs('fromB', READS_LAW, observed(observations, 'fromB'), expected.fromB) ??
    differs('fromOther', READS_LAW, observed(observations, 'fromOther'), expected.fromOther) ??
    differs('inverse', READS_LAW, observed(observations, 'inverse'), expected.inverse) ??
    pass,
  calibrations: [
    {
      name: 'blocked-by reads the same from both ends',
      law: READS_LAW,
      history: { constructed: '3 blocked-by 7' },
      corrupt: (trace) => withValue(trace, 'fromB', [{ type: 'blocked-by', number: 3 }]),
    },
    {
      name: 'a stranger sees the relation',
      law: READS_LAW,
      history: { constructed: '3 related 7' },
      corrupt: (trace) => withValue(trace, 'fromOther', [{ type: 'related', number: 3 }]),
    },
  ],
})

// The stored direction, from 0012's comment: issue_number blocks, is a duplicate of, or relates to related_number.
function storedRows(pair: Pair): RelationRow[] {
  switch (pair.type) {
    case 'blocks':
      return [{ issueNumber: pair.a, relatedNumber: pair.b, kind: 'blocks' }]
    case 'blocked-by':
      return [{ issueNumber: pair.b, relatedNumber: pair.a, kind: 'blocks' }]
    case 'duplicate-of':
      return [{ issueNumber: pair.a, relatedNumber: pair.b, kind: 'duplicate' }]
    case 'duplicated-by':
      return [{ issueNumber: pair.b, relatedNumber: pair.a, kind: 'duplicate' }]
    case 'related':
      return [
        { issueNumber: pair.a, relatedNumber: pair.b, kind: 'related' },
        { issueNumber: pair.b, relatedNumber: pair.a, kind: 'related' },
      ]
  }
}

const STORED_LAW = 'a relation is stored once, in the stored direction'
oracleProperty({
  id: 'relations/stored-once',
  owns: ['worker/relations.ts#relationRow'],
  law: {
    statement:
      'For every two different issues a and b and every type t, relationRow(a, t, b) is the row over the pair {a, b} in which issue_number blocks, is a duplicate of, or (either way round) relates to related_number, as t says.',
    authority:
      'migrations/0012 (\'stored once: issue_number blocks related_number ("blocks"), is a duplicate of it ("duplicate")\' and its CHECKs); worker/relations.test.ts \'a blocked-by relation is stored as the other issue blocking this one\'; worker/relations.ts',
    limits: 'Self-relations are not generated.',
  },
  histories: {
    arbitrary: pairArbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: TYPES,
    constructed: TYPES.map((type) => ({ name: `3 ${type} 7`, enters: [type], build: (): PairHistory => ({ a: 3, offset: 4, type, other: 1 }) })),
  },
  resolve: resolvePair,
  model: (pair) => ({ allowed: storedRows(pair), states: [pair.type] }),
  reached: (_pair, _trace, expected) => expected.states,
  driver: (pair, observe) => {
    try {
      observe('row', relationRow(pair.a, pair.type, pair.b))
    } catch (error) {
      observe('row', { threw: String(error) })
    }
  },
  check: (_pair, observations, expected): Verdict => {
    const row = observed(observations, 'row')
    return expected.allowed.some((allowed) => differs('row', STORED_LAW, row, allowed) === undefined)
      ? pass
      : violation('row', 'not the stored row', STORED_LAW, { actual: row, expected: expected.allowed })
  },
  calibrations: [
    {
      name: 'blocked-by stored the way it was said',
      law: STORED_LAW,
      history: { constructed: '3 blocked-by 7' },
      corrupt: (trace) => withValue(trace, 'row', { issueNumber: 3, relatedNumber: 7, kind: 'blocks' }),
    },
    {
      name: 'the type stored as the kind',
      law: STORED_LAW,
      history: { constructed: '3 duplicate-of 7' },
      corrupt: (trace) => withValue(trace, 'row', { issueNumber: 3, relatedNumber: 7, kind: 'duplicate-of' }),
    },
  ],
})

// Sets of rows the constraints allow: issue numbers 1 to 6, one row per pair, no self-relation, and an issue n.
type SetHistory = { rows: Array<{ a: number; offset: number; kind: RelationRow['kind'] }>; n: number }
const pairKey = (a: number, offset: number) => {
  const b = ((a - 1 + offset) % 6) + 1
  return a < b ? `${a}-${b}` : `${b}-${a}`
}
const setArbitrary: fc.Arbitrary<SetHistory> = fc.record({
  rows: fc.uniqueArray(fc.record({ a: fc.integer({ min: 1, max: 6 }), offset: fc.integer({ min: 1, max: 5 }), kind: fc.constantFrom(...KINDS) }), {
    maxLength: 8,
    selector: (row) => pairKey(row.a, row.offset),
  }),
  n: fc.integer({ min: 1, max: 6 }),
})
type RowSet = { rows: RelationRow[]; n: number }
const resolveSet = (history: SetHistory): RowSet => ({
  rows: history.rows.map((row) => ({ issueNumber: row.a, relatedNumber: ((row.a - 1 + row.offset) % 6) + 1, kind: row.kind })),
  n: history.n,
})
const byEntry = (a: { type: string; number: number }, b: { type: string; number: number }) => a.number - b.number || a.type.localeCompare(b.type)

const SET_LAW = "an issue's relations"
oracleProperty({
  id: 'relations/of-an-issue',
  owns: ['worker/relations.ts#relationsOf'],
  law: {
    statement:
      'For every set of rows the 0012 constraints allow and every issue n, relationsOf returns one entry per row that names n, as it reads from n, and nothing else, in any order.',
    authority:
      "worker/relations.ts ('An issue's relations, each as it reads from that issue, out of the rows that name it'); migrations/0012 (one row per pair, no self-relation); worker/index.ts (the query has no ORDER BY)",
    limits: 'Rows the constraints forbid are not generated.',
  },
  histories: {
    arbitrary: setArbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: ['as-issue', 'as-related', 'skips-rows', 'none'],
    constructed: [
      {
        name: 'n on both sides, beside a stranger',
        enters: ['as-issue', 'as-related', 'skips-rows'],
        build: (): SetHistory => ({
          rows: [
            { a: 3, offset: 1, kind: 'blocks' },
            { a: 2, offset: 1, kind: 'duplicate' },
            { a: 5, offset: 1, kind: 'related' },
          ],
          n: 3,
        }),
      },
      { name: 'no rows', enters: ['none'], build: (): SetHistory => ({ rows: [], n: 1 }) },
    ],
  },
  resolve: resolveSet,
  model: (set) => {
    const entries = set.rows.flatMap((row) => {
      if (row.issueNumber === set.n) return [{ type: KIND_READS[row.kind], number: row.relatedNumber }]
      if (row.relatedNumber === set.n) return [{ type: OTHER_END[KIND_READS[row.kind]], number: row.issueNumber }]
      return []
    })
    const states = [
      ...(set.rows.some((row) => row.issueNumber === set.n) ? ['as-issue'] : []),
      ...(set.rows.some((row) => row.relatedNumber === set.n) ? ['as-related'] : []),
      ...(set.rows.some((row) => row.issueNumber !== set.n && row.relatedNumber !== set.n) ? ['skips-rows'] : []),
      ...(entries.length === 0 ? ['none'] : []),
    ]
    return { entries: [...entries].sort(byEntry), states }
  },
  reached: (_set, _trace, expected) => expected.states,
  driver: (set, observe) => {
    try {
      observe('relations', relationsOf(set.rows, set.n))
    } catch (error) {
      observe('relations', { threw: String(error) })
    }
  },
  // Any order is allowed, so both sides are compared sorted.
  check: (_set, observations, expected): Verdict => {
    const relations = observed(observations, 'relations')
    const sorted = Array.isArray(relations) ? [...(relations as Array<{ type: string; number: number }>)].sort(byEntry) : relations
    return differs('relations', SET_LAW, sorted, expected.entries) ?? pass
  },
  calibrations: [
    {
      name: 'a row read from the wrong end',
      law: SET_LAW,
      history: { constructed: 'n on both sides, beside a stranger' },
      corrupt: (trace) =>
        withValue(trace, 'relations', [
          { type: 'blocks', number: 4 },
          { type: 'duplicate-of', number: 2 },
        ]),
    },
    {
      name: 'a stranger row kept',
      law: SET_LAW,
      history: { constructed: 'n on both sides, beside a stranger' },
      corrupt: (trace) =>
        withValue(trace, 'relations', [
          { type: 'blocks', number: 4 },
          { type: 'duplicated-by', number: 2 },
          { type: 'related', number: 6 },
        ]),
    },
  ],
})
