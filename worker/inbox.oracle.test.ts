/*
This oracle owns who a comment mentions: the list of user ids that
`mentionedIds(body, users)` returns, which the Worker stores on the comment and
which the Inbox triggers on `issue_events` turn into notifications. It also owns
what `PATCH /api/inbox` marks read or unread. It owns `mentionedIds` and
`parseInboxUpdate` in `worker/inbox.ts`.

```ts
mentionedIds('cc @grace hopper, @ADA LOVELACE.', users) // → ['grace', 'ada']: "@" and a full name, in any case
mentionedIds('@ſam', [{ id: 'sam', name: 'Sam' }]) // → ['sam']: ſ is s in another case
mentionedIds('@Ada Lovelaces', [ada, { id: 'short', name: 'Ada' }]) // → ['short']: the longest name that ends a word
mentionedIds('@Adá hi', [{ id: 'short', name: 'Ada' }]) // → []: the accent is part of the word
mentionedIds('@Ada Lovelace', [{ id: 'a1', name: 'Ada Lovelace' }, { id: 'a2', name: 'ada lovelace' }]) // → ['a1', 'a2']
parseInboxUpdate({ issues: [3, 1, 3], read: true }) // → ok, { issues: [3, 1], read: true }
parseInboxUpdate({ issues: Array(501).fill(1), read: true }) // → refused: the cap counts the list as sent
```

The obvious implementation lowercases the names, matches case-insensitively,
then looks the matched text up by its lowercase. Those are two different ideas
of case: `/iu` says ſ is s, but 'ſ'.toLowerCase() is still ſ, so `@ſam` matched
Sam and came back as `null`, and the trigger silently dropped the notification.
'İ'.toLowerCase() is two characters, so a name with İ was never matched at all.

Three parts decide the answer. The at: an "@" that does not follow a letter,
mark or number, so "grace@Grace Hopper" is an address, not a mention. The fit:
a user's full name right after the at, letter for letter in any case, followed
by the end of the text or by something that is not a letter, mark or number.
The pick: of the names that fit one at, the longest; every user with that name
is mentioned, and the text it covers is not read again.

For every comment text and list of users, `mentionedIds` returns the ids of
the users the at, the fit and the pick mention, each once, in the order of
their first mention, users who share a name in the order of the list, and it
never throws. The source is the comment on `mentionedIds` ("@" and their full
name, in any case, standing as its own word ... longer names are tried
first), `worker/inbox.test.ts`, docs/data.md (a comment mentions someone with "@"
and their full name), and five decisions by Claude for Nick (GitHub
Reuzehagel), who delegated them, 2026-12-11: a name in any case always gives
its user's id; "in any case" is Unicode simple case folding, letter for letter;
marks are part of a word on both sides; everyone with the mentioned name is
told; and a name that does not end a word gives way to a shorter one that does.

The model works on code points and never builds the production pattern: it
walks the text, finds each at, and compares each name letter by letter, asking
the platform whether two single letters are the same in any case. A history
is user names plus parts of the text: fixed pieces (case variants such as ſ, K,
µ, ς, ß and İ, accents, an address, a name with a longer one beside it), letters
from the alphabet the names use, and mentions of one of its own users, which
resolve spells in a mix of case partners, sometimes one letter short, and
follows with a space, punctuation, a letter, an accent or another at. The
driver records the returned list, or the error. The check compares it exactly.

For every JSON body, `parseInboxUpdate` accepts exactly a plain object whose
`issues` is a list of 1 to 500 whole numbers from 1 and whose `read` is true or
false, and returns the issues once each, in order of first appearance, with
`read`; anything else is refused with the message of one invalid field. Nick
decided on 2026-12-11 that the 500 cap counts the list as sent, repeats
included: it bounds the request, and the client never sends more than 300.

Limits. Texts with lone surrogates (half of a character that takes two UTF-16
units) are not generated: the Worker passes them on from JSON, and nothing
decides how they compare. User names come from the users table, whose CHECK
keeps them non-blank; ids are opaque, so the histories number them.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { mentionedIds, parseInboxUpdate } from './inbox'

// A mention of names[user % names.length]: spell 0 is the name as stored, any other mixes in case partners; short drops
// its last letter; after is what follows it.
type Mention = { user: number; spell: number; short: boolean; after: string }
type History = { names: string[]; parts: Array<string | Mention> }
// names[i] is the name of the user with id `u${i}`.
type Plan = { names: string[]; body: string }
type Expected = { ids: string[]; states: string[] }

// Letters with tricky case partners, accents, digits and punctuation: user names and mentions are drawn from these.
const letters = [
  'a',
  'A',
  'd',
  's',
  'S',
  'ſ',
  'k',
  'K',
  'K',
  'ß',
  'ẞ',
  'σ',
  'ς',
  'Σ',
  'i',
  'I',
  'İ',
  'ı',
  'µ',
  'μ',
  'Μ',
  'é',
  '́',
  '1',
  '_',
  '.',
  '-',
  '😀',
]
const unit = fc.constantFrom(...letters)
const knownNames = ['Ada', 'Ada Lovelace', 'ada lovelace', 'Grace Hopper', 'Sam', 'Νίκος', 'İlker', 'Ilker', 'Kim', 'J. (Doe)', 'Ada @Sam', 'é']
const name = fc.oneof(fc.constantFrom(...knownNames), fc.string({ unit, minLength: 1, maxLength: 4 }))
const pieces = [
  '@Ada',
  '@ADA',
  '@ada lovelace',
  '@Ada Lovelace',
  '@Ada Lovelaces',
  '@Ada Love',
  '@ſam',
  '@SAM',
  '@νίκοσ',
  '@ΝΊΚΟΣ',
  '@İlker',
  '@ilker',
  '@ılker',
  '@Kim',
  '@Adá',
  'é@Ada',
  'grace@Grace Hopper',
  '@Grace Hopper,',
  '@J. (Doe)x',
  '@J. (Doe).',
  '@Ada @Sam',
  '@é',
  ' ',
  '.',
  ' ',
  '@',
]
const mention = fc.record({
  user: fc.nat({ max: 3 }),
  spell: fc.nat({ max: 15 }),
  short: fc.boolean(),
  after: fc.constantFrom('', ' ', ',', '.', 's', 'x', '́', '@', '_', '1'),
})
// A few parts (size small); any text of up to 64 code points goes back as one part per code point.
const part: fc.Arbitrary<string | Mention> = fc.oneof(
  { arbitrary: mention, weight: 3 },
  { arbitrary: fc.constantFrom(...pieces), weight: 2 },
  { arbitrary: fc.string({ unit, maxLength: 4 }), weight: 1 },
  { arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }), weight: 1 },
)
const arbitrary: fc.Arbitrary<History> = fc.record({
  names: fc.array(name, { maxLength: 4 }),
  parts: fc.array(part, { maxLength: 64, size: 'small' }),
})
const literal = (names: string[], body: string): History => ({ names, parts: [...body] })

const isWordPart = (letter: string | undefined) => letter !== undefined && /[\p{L}\p{M}\p{N}]/u.test(letter)
// Two single letters are the same in any case when the platform's case-insensitive comparison says so (simple case folding).
const folds = new Map<string, boolean>()
function sameLetter(a: string, b: string) {
  if (a === b) return true
  const key = `${a}\u0000${b}`
  let same = folds.get(key)
  if (same === undefined) {
    same = new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'iu').test(b)
    folds.set(key, same)
  }
  return same
}
const lettersFit = (name: string[], text: string[], start: number) =>
  start + name.length <= text.length && name.every((letter, k) => sameLetter(letter, text[start + k]!))

// The grammar's resolver, not the model: spells each mention part out of its user's name.
const partners = (letter: string) =>
  [...new Set([letter, letter.toLowerCase(), letter.toUpperCase(), ...letters])].filter(
    (other) => [...other].length === 1 && sameLetter(letter, other),
  )
function resolve(history: History): Plan {
  const body = history.parts.map((part) => {
    if (typeof part === 'string') return part
    const name = history.names[part.user % Math.max(history.names.length, 1)]
    if (name === undefined) return '@' + part.after
    const spelled = [...name].map((letter, k) => {
      const options = partners(letter)
      return part.spell === 0 ? letter : options[(part.spell * (k + 1)) % options.length]!
    })
    if (part.short && spelled.length > 1) spelled.pop()
    return '@' + spelled.join('') + part.after
  })
  return { names: history.names, body: body.join('') }
}

function model(history: Plan): Expected {
  const users = history.names.map((name, index) => ({ id: `u${index}`, name: [...name] }))
  const text = [...history.body]
  const ids: string[] = []
  const states = new Set<string>()
  let i = 0
  while (i < text.length) {
    if (text[i] !== '@') {
      i++
      continue
    }
    // The at: an "@" right after a letter, mark or number is part of a word, like an address.
    const close = users.filter((user) => lettersFit(user.name, text, i + 1))
    const fits = close.filter((user) => !isWordPart(text[i + 1 + user.name.length]))
    if (isWordPart(text[i - 1])) {
      if (fits.length > 0) states.add('word-before-at')
      i++
      continue
    }
    if (close.some((user) => /\p{M}/u.test(text[i + 1 + user.name.length] ?? ''))) states.add('mark-after-name')
    if (fits.length === 0) {
      i++
      continue
    }
    // The pick: the longest name that fits; everyone with it.
    const longest = Math.max(...fits.map((user) => user.name.length))
    const picked = fits.filter((user) => user.name.length === longest)
    if (close.some((user) => user.name.length > longest)) states.add('shorter-name-fallback')
    if (picked.length > 1) states.add('same-name')
    if (picked.some((user) => user.name.join('') !== text.slice(i + 1, i + 1 + longest).join(''))) states.add('case-folded')
    for (const user of picked) if (!ids.includes(user.id)) ids.push(user.id)
    i += 1 + longest
  }
  states.add(ids.length > 0 ? 'mentioned' : 'nobody')
  return { ids, states: [...states] }
}

// The driver: the real function, on the users table's rows.
function driver(history: Plan, observe: (checkpoint: string, value: unknown) => void) {
  const users = history.names.map((name, index) => ({ id: `u${index}`, name }))
  try {
    observe('mentions', mentionedIds(history.body, users))
  } catch (error) {
    observe('mentions', { threw: String(error) })
  }
}

const LAW = 'who a comment mentions'
function check(_history: Plan, observations: ReadonlyArray<Observation>, expected: Expected): Verdict {
  const mentions = observations.find((observation) => observation.checkpoint === 'mentions')?.value
  return differs('mentions', LAW, mentions, expected.ids) ?? pass
}

const withMentions = (trace: ReadonlyArray<Observation>, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === 'mentions' ? { ...observation, value } : observation))

oracleProperty({
  id: 'inbox/mentions',
  owns: ['worker/inbox.ts#mentionedIds'],
  law: {
    statement:
      'For every comment text and list of users, mentionedIds returns, each once and in the order of first mention, the ids of every user whose full name follows an "@" that is not inside a word, letter for letter in any case (simple case folding), and ends a word; of the names that fit one "@" the longest counts, every user with it is mentioned, and the text it covers is not read again. It never throws.',
    authority:
      "worker/inbox.ts comment on mentionedIds ('in any case, standing as its own word', 'Longer names are tried first'); worker/inbox.test.ts; docs/data.md (a comment mentions someone with '@' and their full name); Decision by Claude for Nick (GitHub Reuzehagel), delegated, 2026-12-11: a name in any case always gives its user's id; any case is simple case folding, letter for letter; marks are part of a word on both sides; everyone with the mentioned name is told; a name that does not end a word gives way to a shorter one that does.",
    limits:
      'Texts with lone surrogates are not generated. User names are non-blank, as the users table CHECK keeps them. Same-name users come in list order, and ids are opaque, so histories number them.',
  },
  histories: {
    arbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['mentioned', 'case-folded', 'same-name', 'shorter-name-fallback', 'mark-after-name', 'word-before-at'],
    measured: ['nobody'],
    constructed: [
      {
        name: 'two names in other cases',
        enters: ['mentioned', 'case-folded'],
        build: (): History => literal(['Ada Lovelace', 'Grace Hopper'], 'cc @grace hopper, @ADA LOVELACE.'),
      },
      { name: 'long s', enters: ['mentioned', 'case-folded'], build: (): History => literal(['Sam'], '@ſam') },
      { name: 'final sigma typed as sigma', enters: ['mentioned', 'case-folded'], build: (): History => literal(['Νίκος'], '@νίκοσ hi') },
      { name: 'dotted capital I as stored', enters: ['mentioned'], build: (): History => literal(['İlker'], '@İlker') },
      {
        name: 'two users with one name',
        enters: ['mentioned', 'same-name', 'case-folded'],
        build: (): History => literal(['Ada Lovelace', 'ada lovelace'], '@Ada Lovelace'),
      },
      {
        name: 'longer name does not end a word',
        enters: ['mentioned', 'shorter-name-fallback'],
        build: (): History => literal(['Ada Lovelace', 'Ada'], '@Ada Lovelaces'),
      },
      { name: 'accent after the name', enters: ['mark-after-name'], build: (): History => literal(['Ada'], '@Adá hi') },
      { name: 'accent before the at', enters: ['word-before-at'], build: (): History => literal(['Ada'], 'josé@Ada') },
      { name: 'an address', enters: ['word-before-at'], build: (): History => literal(['Grace Hopper'], 'mail grace@Grace Hopper') },
      { name: 'a name holding a mention', enters: ['mentioned'], build: (): History => literal(['Ada @Sam', 'Sam'], '@Ada @Sam then @Sam') },
    ],
  },
  // With no users, mentionedIds returns before it builds a pattern; the bound keeps that shortcut.
  work: { ratio: 1.09 },
  resolve,
  model,
  reached: (_history, _trace, expected) => expected.states,
  driver,
  check,
  calibrations: [
    { name: 'a case variant comes back as null', law: LAW, history: { constructed: 'long s' }, corrupt: (trace) => withMentions(trace, [null]) },
    {
      name: 'only the last of two same-named users',
      law: LAW,
      history: { constructed: 'two users with one name' },
      corrupt: (trace) => withMentions(trace, ['u1']),
    },
    { name: 'the accent ignored', law: LAW, history: { constructed: 'accent after the name' }, corrupt: (trace) => withMentions(trace, ['u0']) },
    {
      name: 'mention order lost',
      law: LAW,
      history: { constructed: 'two names in other cases' },
      corrupt: (trace) => withMentions(trace, ['u0', 'u1']),
    },
    {
      name: 'a mention read twice',
      law: LAW,
      history: { constructed: 'a name holding a mention' },
      corrupt: (trace) => withMentions(trace, ['u0', 'u1', 'u1']),
    },
  ],
})

// Marking Inbox entries read or unread: PATCH /api/inbox's body.
type UpdateJson = string | number | boolean | null | Array<string | number | boolean | null>
type UpdateHistory =
  | { kind: 'object'; issues: UpdateJson | undefined; read: UpdateJson | undefined; extra: string | undefined }
  | { kind: 'other'; value: UpdateJson | undefined }
const UPDATE_ERR = {
  body: 'Body must be a JSON object',
  issues: 'issues must be a list of 1 to 500 issue numbers',
  read: 'read must be true or false',
}
// Issue numbers: whole numbers from 1 (repeats likely), and the near misses around them.
const issueNumber = fc.oneof(
  { arbitrary: fc.integer({ min: 1, max: 6 }), weight: 6 },
  { arbitrary: fc.constantFrom<string | number | boolean | null>(0, -1, 1.5, '1', null, true, 1e21), weight: 1 },
)
const updateArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      issues: fc.option(
        fc.oneof(
          { arbitrary: fc.array(issueNumber, { maxLength: 501, size: 'small' }), weight: 6 },
          { arbitrary: fc.constantFrom<UpdateJson>(1, 'x', null, true), weight: 1 },
        ),
        { nil: undefined, freq: 8 },
      ),
      read: fc.option(fc.oneof({ arbitrary: fc.boolean(), weight: 6 }, { arbitrary: fc.constantFrom<UpdateJson>('true', 1, null, 'x'), weight: 1 }), {
        nil: undefined,
        freq: 8,
      }),
      extra: fc.option(fc.constantFrom('id', '__proto__', 'toString'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.constantFrom<UpdateJson>(null, 'x', 0, [1]), { nil: undefined }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<UpdateHistory>

function updateText(history: UpdateHistory): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = (['issues', 'read'] as const)
    .filter((field) => history[field] !== undefined)
    .map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

type UpdateOutcome = { ok: true; value: { issues: number[]; read: boolean } } | { ok: false; error: string }
// The update rules: 1 to 500 issue numbers as sent (Nick's decision: the cap counts the list, repeats included), each a
// whole number from 1, kept once each in order of first appearance; read true or false. Both invalid: either message.
function updateModel(history: UpdateHistory): { allowed: UpdateOutcome[]; states: string[] } {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: UPDATE_ERR.body }], states: ['not-an-object'] }
  const { issues, read } = history
  const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0
  const issuesOk = Array.isArray(issues) && issues.length >= 1 && issues.length <= 500 && issues.every(isNumber)
  const readOk = typeof read === 'boolean'
  if (issuesOk && readOk) {
    const once: number[] = []
    for (const n of issues as number[]) if (!once.includes(n)) once.push(n)
    return { allowed: [{ ok: true, value: { issues: once, read } }], states: once.length < issues.length ? ['accepted', 'repeats'] : ['accepted'] }
  }
  const allowed: UpdateOutcome[] = [
    ...(issuesOk ? [] : [{ ok: false as const, error: UPDATE_ERR.issues }]),
    ...(readOk ? [] : [{ ok: false as const, error: UPDATE_ERR.read }]),
  ]
  return { allowed, states: [...(issuesOk ? [] : ['issues-invalid']), ...(readOk ? [] : ['read-invalid'])] }
}

const UPDATE_LAW = 'inbox update body'
const update = (issues: UpdateJson | undefined, read: UpdateJson | undefined): UpdateHistory => ({ kind: 'object', issues, read, extra: undefined })
const withUpdate = (trace: ReadonlyArray<Observation>, value: UpdateOutcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value } : observation))
const numbers = (count: number) => Array.from({ length: count }, (_, i) => (i % 6) + 1)

oracleProperty({
  id: 'inbox/update',
  owns: ['worker/inbox.ts#parseInboxUpdate'],
  law: {
    statement:
      'For every JSON body, parseInboxUpdate accepts exactly a plain object whose issues is a list of 1 to 500 whole numbers from 1 and whose read is true or false; it returns the issues once each, in order of first appearance, and read, ignores other fields, refuses the rest with the message of one invalid field, and never throws.',
    authority:
      "worker/inbox.ts comment on parseInboxUpdate ('marks everything you were told about these issues read, or unread') and its error messages; worker/inbox.test.ts; src/data/inbox.ts (sends { issues, read }); Decision by Nick (GitHub Reuzehagel), 2026-12-11: the 500 cap counts the list as sent, repeats included",
    limits:
      'Which invalid field a refusal names is open. Whether the issues exist is not checked: the update touches only rows that do. Numbers above 2^53 are accepted.',
  },
  histories: {
    arbitrary: updateArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'repeats', 'issues-invalid', 'read-invalid', 'not-an-object'],
    constructed: [
      { name: 'repeats kept once, in order', enters: ['accepted', 'repeats'], build: () => update([3, 1, 3], true) },
      { name: 'mark unread', enters: ['accepted'], build: () => update([2], false) },
      { name: 'five hundred numbers', enters: ['accepted', 'repeats'], build: () => update(numbers(500), true) },
      { name: 'five hundred and one repeats', enters: ['issues-invalid'], build: () => update(numbers(501), true) },
      { name: 'no issues', enters: ['issues-invalid'], build: () => update([], true) },
      { name: 'issue zero', enters: ['issues-invalid'], build: () => update([0], true) },
      { name: 'an issue number as text', enters: ['issues-invalid'], build: () => update(['1'], true) },
      { name: 'issues not a list', enters: ['issues-invalid'], build: () => update(1, true) },
      { name: 'read as text', enters: ['read-invalid'], build: () => update([1], 'true') },
      { name: 'read missing', enters: ['read-invalid'], build: () => update([1], undefined) },
      { name: 'both invalid', enters: ['issues-invalid', 'read-invalid'], build: () => update('x', 'x') },
      { name: 'a null body', enters: ['not-an-object'], build: (): UpdateHistory => ({ kind: 'other', value: null }) },
    ],
  },
  model: updateModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: (history, observe) => {
    const text = updateText(history)
    try {
      observe('result', parseInboxUpdate(text === undefined ? undefined : JSON.parse(text)))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  },
  check: (_history, observations, expected) => {
    const result = observations.find((observation) => observation.checkpoint === 'result')?.value
    if (expected.allowed.length === 1) return differs('result', UPDATE_LAW, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', UPDATE_LAW, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', UPDATE_LAW, { actual: result, expected: expected.allowed })
  },
  calibrations: [
    {
      name: 'repeats kept',
      law: UPDATE_LAW,
      history: { constructed: 'repeats kept once, in order' },
      corrupt: (trace) => withUpdate(trace, { ok: true, value: { issues: [3, 1, 3], read: true } }),
    },
    {
      name: 'order lost',
      law: UPDATE_LAW,
      history: { constructed: 'repeats kept once, in order' },
      corrupt: (trace) => withUpdate(trace, { ok: true, value: { issues: [1, 3], read: true } }),
    },
    {
      name: 'cap counts distinct issues',
      law: UPDATE_LAW,
      history: { constructed: 'five hundred and one repeats' },
      corrupt: (trace) => withUpdate(trace, { ok: true, value: { issues: [1, 2, 3, 4, 5, 6], read: true } }),
    },
    {
      name: 'read as text accepted',
      law: UPDATE_LAW,
      history: { constructed: 'read as text' },
      corrupt: (trace) => withUpdate(trace, { ok: true, value: { issues: [1], read: true } }),
    },
  ],
})
