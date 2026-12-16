/*
This oracle owns the Worker's promise about question and answer request bodies:
what `POST /api/issues/:n/questions` stores as the question's text, options,
person asked and blocking flag, and what `POST …/questions/:id/answer` takes as
the answer, or the message that refuses the body. It owns `parseNewQuestion`
and `parseAnswer` in `worker/issue-input.ts`.

```ts
parseNewQuestion({ body: ' Which way? ', options: [{ label: 'A', reason: 'Smaller' }, { label: 'B', reason: 'Faster' }], askedOf: 'u1' })
// → ok, { body: 'Which way?', options: [A, B] in order, askedOf: 'u1', blocking: true }
parseNewQuestion({ body: 'Which way?', options: [5 options], askedOf: 'u1' }) // → refused: 2 to 4 options
parseNewQuestion({ …, options: [{ label: 'Yes', … }, { label: ' yes ', … }] }) // → refused: two labels the same ignoring case
parseAnswer({ option: 1 }, 3) // → ok, { option: 1 }
parseAnswer({ body: ' Neither ' }, 3) // → ok, { body: 'Neither' }
parseAnswer({ option: 1, body: 'Neither' }, 3) // → refused: exactly one of option or body
```

Why is `{ option: null, body: 'Neither' }` refused when its option says
nothing? A field that is present must be valid, and an answer is one thing:
the chosen option or the person's own words. A parser that reads "option
unless it is null" lets a client send both and store whichever it read first.

Three parts decide each answer. The text: the comment rules, a string with
something to see once trimmed, at most 10,000 code points, stored trimmed. The
options: a list of 2 to 4, each an object whose label is a string with
something to see once trimmed, at most 80 code points, and whose reason is the
same at most 200, both stored trimmed and nothing else kept, in the order sent,
with no two trimmed labels equal once lowercased. The choice: exactly one of
`option` and `body` present, where `option` is a whole number from 0 to one
less than the question's option count.

For every JSON body, `parseNewQuestion` accepts exactly the bodies whose `body`
is the text, whose `options` are the options, whose `askedOf` is a non-empty
string and whose `blocking` is absent or a boolean; it returns the trimmed
text, the trimmed options, `askedOf` as sent and `blocking` (true when
absent), and never throws. A body with several invalid fields may be refused
with any one field's message. For every JSON body and every option count from
2 to 4, `parseAnswer` accepts exactly the bodies with one choice: an `option`
in range comes back as `{ option }`, a `body` that is the text comes back as
`{ body }` trimmed; both or neither present is refused with "Send exactly one
of option or body", and it never throws. The source is the plan on TCK-28:
Decision by Nick (GitHub Reuzehagel), 2026-12-16, and for the text the comment
rules in `worker/issue-input.ts` and `comment-input.oracle.test.ts`.

The model reads the body's fields from the history. A history is a body:
texts from edge strings (blank, invisible, padded, each limit at and over,
astral, a lone surrogate), option lists of 0 to 6 entries drawn from labels
that collide by case (Yes and yes, İ and i̇, ß and SS) and reasons at and over
their limit, entries that aren't objects, other JSON for every field, and an
unknown key, `__proto__` among them. The driver sends the body as JSON text,
parses it as `request.json()` does, calls the parser and records the result or
the error. The check compares it with the allowed outcomes.

Limits. Case is JavaScript's `toLowerCase`, without case folding, so ß and SS,
or σ and ς, are different labels. Lone surrogates count as visible and as one
character. Whether `askedOf` names a person is checked by the Worker, as is
the option count, which comes from the stored question. An `option` of -0 may
come back as 0 or -0. Duplicate keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseAnswer, parseNewQuestion } from './issue-input'

type Json = string | number | boolean | null | string[]
// undefined: the key is absent from its object
type Slot = Json | undefined
// One entry of the options list: an object with its fields, or some other JSON value.
type Entry = { kind: 'option'; label: Slot; reason: Slot; extra: string | undefined } | { kind: 'other'; value: Json }
type QuestionHistory =
  | { kind: 'object'; body: Slot; options: Entry[] | Slot; askedOf: Slot; blocking: Slot; extra: string | undefined }
  | { kind: 'other'; value: Json | undefined }
type AnswerHistory = {
  count: number
  body: { kind: 'object'; option: Slot; text: Slot; extra: string | undefined } | { kind: 'other'; value: Json | undefined }
}

const ERR = {
  text: 'body must be a non-empty string',
  textLength: 'body must be at most 10000 characters',
  options: 'options must be 2 to 4 options, each with a label of at most 80 characters and a reason of at most 200, no two labels the same',
  askedOf: "askedOf must be a person's id",
  blocking: 'blocking must be true or false',
  choice: 'Send exactly one of option or body',
  option: (count: number) => `option must be a whole number from 0 to ${count - 1}`,
}

// Texts: blank, invisible, padded, each limit at and over, astral, a lone surrogate.
const texts = [
  '',
  ' ',
  '​',
  '﻿ hi ﻿',
  '\ud800',
  '  Which way? \n',
  'Which way?',
  ' Neither ',
  'x'.repeat(10_000),
  'x'.repeat(10_001),
  '😀'.repeat(10_000),
  '😀'.repeat(10_001),
]
// Labels that collide by case once trimmed, and each limit at and over.
const labels = [
  'Yes',
  'yes',
  ' YES ',
  'No',
  'Approve',
  'Change',
  'A',
  'B',
  'C',
  'D',
  'E',
  'İ',
  'i̇',
  'ß',
  'SS',
  'σ',
  'ς',
  '',
  '   ',
  '​',
  '\ud800',
  'x'.repeat(80),
  ` ${'x'.repeat(80)} `,
  'x'.repeat(81),
  '😀'.repeat(80),
  '😀'.repeat(81),
]
const reasons = [
  'Smaller',
  'Faster',
  '  Keeps the API  ',
  '',
  ' ',
  '​',
  'r'.repeat(200),
  ` ${'r'.repeat(200)} `,
  'r'.repeat(201),
  '😀'.repeat(200),
  '😀'.repeat(201),
]
const otherJson = fc.constantFrom<Json>(null, true, false, 0, 42, -1.5, ['x'], [], 'true')
const slot = (values: string[], freq = 6) =>
  fc.option(
    fc.oneof(
      { arbitrary: fc.constantFrom(...values), weight: 5 },
      { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 1 },
      { arbitrary: otherJson, weight: 1 },
    ),
    { nil: undefined, freq },
  )
// '__proto__' and 'toString' are keys a body can carry that shadow prototype names.
const extraKey = (...others: string[]) => fc.option(fc.constantFrom('id', '__proto__', 'toString', ...others), { nil: undefined })
const entry = fc.oneof(
  {
    arbitrary: fc.record({ kind: fc.constant('option' as const), label: slot(labels, 12), reason: slot(reasons, 12), extra: extraKey('pick') }),
    weight: 12,
  },
  { arbitrary: fc.record({ kind: fc.constant('other' as const), value: otherJson }), weight: 1 },
) as fc.Arbitrary<Entry>
const optionsSlot = fc.option(
  fc.oneof({ arbitrary: fc.array(entry, { minLength: 0, maxLength: 6 }), weight: 8 }, { arbitrary: otherJson, weight: 1 }),
  {
    nil: undefined,
    freq: 12,
  },
)
const askedOfSlot = fc.option(fc.oneof(fc.constantFrom<Json>('u1', 'ada', ' ', ''), otherJson), { nil: undefined, freq: 8 })
const blockingSlot = fc.option(fc.oneof(fc.boolean(), otherJson), { nil: undefined, freq: 2 })
const otherBody = fc.record({ kind: fc.constant('other' as const), value: fc.option(otherJson, { nil: undefined }) })

const questionArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      body: slot(texts, 12),
      options: optionsSlot,
      askedOf: askedOfSlot,
      blocking: blockingSlot,
      extra: extraKey('parentId'),
    }),
    weight: 12,
  },
  { arbitrary: otherBody, weight: 1 },
) as fc.Arbitrary<QuestionHistory>

const answerArbitrary = fc.record({
  count: fc.integer({ min: 2, max: 4 }),
  body: fc.oneof(
    {
      arbitrary: fc.record({
        kind: fc.constant('object' as const),
        option: fc.option(fc.oneof(fc.integer({ min: -1, max: 5 }), fc.constantFrom<Json>(-0, 1.5, '1', null, true, [], 1e21)), { nil: undefined }),
        text: slot(texts, 2),
        extra: extraKey('label'),
      }),
      weight: 8,
    },
    { arbitrary: otherBody, weight: 1 },
  ),
}) as fc.Arbitrary<AnswerHistory>

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function objectText(fields: Record<string, string | undefined>, extra: string | undefined): string {
  const entries = Object.entries(fields).flatMap(([key, text]) => (text === undefined ? [] : [`${JSON.stringify(key)}:${text}`]))
  if (extra !== undefined) entries.push(`${JSON.stringify(extra)}:99`)
  return `{${entries.join(',')}}`
}
// JSON.stringify writes -0 as 0, so -0 is written by hand.
const json = (value: Slot) => (value === undefined ? undefined : Object.is(value, -0) ? '-0' : JSON.stringify(value))
const entryText = (item: Entry) =>
  item.kind === 'other' ? JSON.stringify(item.value) : objectText({ label: json(item.label), reason: json(item.reason) }, item.extra)
function questionText(history: QuestionHistory): string | undefined {
  if (history.kind === 'other') return json(history.value)
  const options = Array.isArray(history.options) && history.options.every((item) => typeof item === 'object') ? history.options : undefined
  return objectText(
    {
      body: json(history.body),
      options: options ? `[${(options as Entry[]).map(entryText).join(',')}]` : json(history.options as Slot),
      askedOf: json(history.askedOf),
      blocking: json(history.blocking),
    },
    history.extra,
  )
}
const answerText = ({ body }: AnswerHistory) =>
  body.kind === 'other' ? json(body.value) : objectText({ option: json(body.option), body: json(body.text) }, body.extra)
const send = (text: string | undefined): unknown => (text === undefined ? undefined : JSON.parse(text))

type Outcome = { ok: true; value: unknown } | { ok: false; error: string }
type Expected = { allowed: Outcome[]; states: string[] }

const codePoints = (text: string) => [...text].length
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)
// A trimmed string with something to see, at most `max` code points; undefined when the value breaks that rule.
const shown = (raw: unknown, max: number) => (typeof raw === 'string' && !blank(raw.trim()) && codePoints(raw.trim()) <= max ? raw.trim() : undefined)

// The comment rules, for the question's text and an answer in the person's own words.
function textOutcome(raw: Slot): Outcome {
  if (typeof raw !== 'string' || blank(raw.trim())) return { ok: false, error: ERR.text }
  return codePoints(raw.trim()) <= 10_000 ? { ok: true, value: raw.trim() } : { ok: false, error: ERR.textLength }
}

// The options rule, with the ways a list breaks it named for reach.
function optionsOutcome(raw: Entry[] | Slot): { value?: { label: string; reason: string }[]; broken: string[] } {
  const list = Array.isArray(raw) && raw.every((item) => typeof item === 'object') ? (raw as Entry[]) : undefined
  if (!list) return { broken: ['options-not-a-list'] }
  const broken = [...(list.length < 2 ? ['too-few'] : []), ...(list.length > 4 ? ['too-many'] : [])]
  const value: { label: string; reason: string }[] = []
  for (const item of list) {
    if (item.kind === 'other') {
      broken.push('option-not-an-object')
      continue
    }
    const label = shown(item.label, 80)
    const reason = shown(item.reason, 200)
    if (label === undefined) broken.push(typeof item.label === 'string' && blank(item.label.trim()) ? 'blank-label' : 'bad-label')
    if (reason === undefined) broken.push(typeof item.reason === 'string' && blank(item.reason.trim()) ? 'blank-reason' : 'bad-reason')
    if (label !== undefined && reason !== undefined) value.push({ label, reason })
  }
  const lowered = value.map((option) => option.label.toLowerCase())
  if (new Set(lowered).size < lowered.length) broken.push('same-label')
  return broken.length === 0 ? { value, broken } : { broken: [...new Set(broken)] }
}

function questionModel(history: QuestionHistory): Expected {
  if (history.kind === 'other')
    return {
      allowed: [
        { ok: false, error: ERR.text },
        { ok: false, error: ERR.options },
        { ok: false, error: ERR.askedOf },
      ],
      states: ['not-an-object'],
    }
  const text = textOutcome(history.body)
  const options = optionsOutcome(history.options)
  const askedOfOk = typeof history.askedOf === 'string' && history.askedOf !== ''
  const blockingOk = history.blocking === undefined || typeof history.blocking === 'boolean'
  if (text.ok && options.value && askedOfOk && blockingOk) {
    const blocking = (history.blocking as boolean | undefined) ?? true
    const sent = Array.isArray(history.options) ? (history.options as Entry[]) : []
    const trimmed =
      text.value !== history.body ||
      sent.some((item) => item.kind === 'option' && (item.label !== (item.label as string).trim() || item.reason !== (item.reason as string).trim()))
    return {
      allowed: [{ ok: true, value: { body: text.value, options: options.value, askedOf: history.askedOf, blocking } }],
      states: [
        'accepted',
        ...(trimmed ? ['trimmed'] : []),
        history.blocking === undefined ? 'blocking-by-default' : blocking ? 'blocking' : 'not-blocking',
        `${options.value.length}-options`,
      ],
    }
  }
  // Which invalid field a refusal names is not stated, so each is allowed.
  const allowed: Outcome[] = [
    ...(text.ok ? [] : [text]),
    ...(options.value ? [] : [{ ok: false as const, error: ERR.options }]),
    ...(askedOfOk ? [] : [{ ok: false as const, error: ERR.askedOf }]),
    ...(blockingOk ? [] : [{ ok: false as const, error: ERR.blocking }]),
  ]
  const states = [
    ...(text.ok ? [] : ['text-invalid']),
    ...options.broken,
    ...(askedOfOk ? [] : ['asked-of-invalid']),
    ...(blockingOk ? [] : ['blocking-invalid']),
  ]
  return { allowed, states }
}

// The choice rule: exactly one of option and body is present, and the one present is valid.
function answerModel({ count, body }: AnswerHistory): Expected {
  const hasOption = body.kind === 'object' && body.option !== undefined
  const hasText = body.kind === 'object' && body.text !== undefined
  if (hasOption === hasText) return { allowed: [{ ok: false, error: ERR.choice }], states: [hasOption ? 'both' : 'neither'] }
  if (hasOption) {
    const option = (body as { option: Slot }).option
    if (typeof option !== 'number' || !Number.isInteger(option) || option < 0 || option >= count) {
      return { allowed: [{ ok: false, error: ERR.option(count) }], states: ['option-invalid'] }
    }
    // -0 is the first option; whether it comes back signed is not stated.
    const allowed: Outcome[] = Object.is(option, -0)
      ? [
          { ok: true, value: { option: -0 } },
          { ok: true, value: { option: 0 } },
        ]
      : [{ ok: true, value: { option } }]
    return { allowed, states: ['option', ...(option === count - 1 ? ['last-option'] : [])] }
  }
  const text = textOutcome((body as { text: Slot }).text)
  return text.ok ? { allowed: [{ ok: true, value: { body: text.value } }], states: ['own-words'] } : { allowed: [text], states: ['text-invalid'] }
}

// The driver: the real parser, on the body a Worker would read.
function questionDriver(history: QuestionHistory, observe: (checkpoint: string, value: unknown) => void) {
  try {
    observe('result', parseNewQuestion(send(questionText(history))))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}
function answerDriver(history: AnswerHistory, observe: (checkpoint: string, value: unknown) => void) {
  try {
    observe('result', parseAnswer(send(answerText(history)), history.count))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}

// The check: the observed result is one of the allowed outcomes.
function check(law: string) {
  return (_history: unknown, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const result = observations.find((observation) => observation.checkpoint === 'result')?.value
    if (expected.allowed.length === 1) return differs('result', law, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', law, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', law, { actual: result, expected: expected.allowed })
  }
}

const withResult = (trace: ReadonlyArray<Observation>, value: Outcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value } : observation))
const option = (label: Slot, reason: Slot = 'Smaller', extra: string | undefined = undefined): Entry => ({ kind: 'option', label, reason, extra })
const question = (options: Entry[] | Slot, fields: Partial<{ body: Slot; askedOf: Slot; blocking: Slot; extra: string }> = {}): QuestionHistory => ({
  kind: 'object',
  body: 'body' in fields ? fields.body : 'Which way?',
  options,
  askedOf: 'askedOf' in fields ? fields.askedOf : 'u1',
  blocking: fields.blocking,
  extra: fields.extra,
})
const two = [option('A', 'Smaller'), option('B', 'Faster')]
const answer = (count: number, fields: { option?: Slot; text?: Slot; extra?: string }): AnswerHistory => ({
  count,
  body: { kind: 'object', option: fields.option, text: fields.text, extra: fields.extra },
})

const QUESTION_LAW = 'question body'
oracleProperty({
  id: 'question-input/question',
  owns: ['worker/issue-input.ts#parseNewQuestion'],
  law: {
    statement:
      'For every JSON body, parseNewQuestion accepts exactly the bodies whose body follows the comment rules, whose options are a list of 2 to 4 objects each with a label (trimmed, something to see, at most 80 code points) and a reason (the same, at most 200), no two trimmed labels equal once lowercased, whose askedOf is a non-empty string and whose blocking is absent or a boolean; returns the trimmed text, the trimmed { label, reason } options in the order sent, askedOf as sent and blocking (true when absent); refuses the rest with the message of one invalid field; and never throws.',
    authority:
      "Decision by Nick (GitHub Reuzehagel), 2026-12-16, the plan on TCK-28 ('the body text follows the comment rules; 2–4 options; each label trimmed, visible, ≤ 80 code points; each reason trimmed, visible, ≤ 200; labels distinct ignoring case; askedOf a non-empty string (the route checks it's a person); blocking a boolean, default true'); worker/issue-input.ts parseComment and comment-input.oracle.test.ts for the comment rules; worker/text.ts ('Code points, as SQLite's length() counts them')",
    limits:
      'Case is JavaScript toLowerCase without case folding: ß and SS, σ and ς are different labels. Lone surrogates count as visible and as one character. Whether askedOf names a person is checked by the Worker. Which invalid field a refusal names is open. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: questionArbitrary,
    runs: 300,
    fixedSeeds: [20261216],
    states: [
      'accepted',
      'trimmed',
      'blocking-by-default',
      'blocking',
      'not-blocking',
      '2-options',
      '3-options',
      '4-options',
      'text-invalid',
      'options-not-a-list',
      'too-few',
      'too-many',
      'option-not-an-object',
      'blank-label',
      'bad-label',
      'blank-reason',
      'bad-reason',
      'same-label',
      'asked-of-invalid',
      'blocking-invalid',
      'not-an-object',
    ],
    constructed: [
      {
        name: 'a padded question',
        enters: ['accepted', 'trimmed', 'blocking-by-default', '2-options'],
        build: () => question([option(' YES ', '  Keeps the API  ', 'pick'), option('No')], { body: '  Which way? \n', extra: 'parentId' }),
      },
      {
        name: 'labels at the limit',
        enters: ['accepted', 'trimmed', 'blocking', '3-options'],
        build: () => question([option(` ${'x'.repeat(80)} `), option('😀'.repeat(80)), option('A', 'r'.repeat(200))], { blocking: true }),
      },
      {
        name: 'four options, not blocking',
        enters: ['accepted', 'not-blocking', '4-options'],
        build: () => question([option('A'), option('B'), option('C'), option('D', '😀'.repeat(200))], { blocking: false }),
      },
      {
        name: 'labels that differ only without case folding',
        enters: ['accepted', '4-options'],
        build: () => question([option('ß'), option('SS'), option('σ'), option('ς')]),
      },
      { name: 'a blank question', enters: ['text-invalid'], build: () => question(two, { body: '​' }) },
      { name: 'question text over the limit', enters: ['text-invalid'], build: () => question(two, { body: '😀'.repeat(10_001) }) },
      { name: 'options as text', enters: ['options-not-a-list'], build: () => question('true') },
      { name: 'no options', enters: ['options-not-a-list'], build: () => question(undefined) },
      { name: 'one option', enters: ['too-few'], build: () => question([option('A')]) },
      { name: 'an empty list', enters: ['too-few'], build: () => question([]) },
      { name: 'five options', enters: ['too-many'], build: () => question([option('A'), option('B'), option('C'), option('D'), option('E')]) },
      { name: 'an option that is a number', enters: ['option-not-an-object'], build: () => question([option('A'), { kind: 'other', value: 42 }]) },
      { name: 'a label of spaces', enters: ['blank-label'], build: () => question([option('A'), option('   ')]) },
      { name: 'a label over the limit', enters: ['bad-label'], build: () => question([option('A'), option('😀'.repeat(81))]) },
      { name: 'a label that is not text', enters: ['bad-label'], build: () => question([option('A'), option(null)]) },
      {
        name: 'a missing reason',
        enters: ['bad-reason'],
        build: () => question([option('A'), { kind: 'option', label: 'B', reason: undefined, extra: undefined }]),
      },
      { name: 'an invisible reason', enters: ['blank-reason'], build: () => question([option('A'), option('B', '​')]) },
      { name: 'a reason over the limit', enters: ['bad-reason'], build: () => question([option('A'), option('B', 'r'.repeat(201))]) },
      { name: 'the same label in two cases', enters: ['same-label'], build: () => question([option('Yes'), option(' YES ')]) },
      { name: 'the same label by dotted I', enters: ['same-label'], build: () => question([option('İ'), option('i̇'), option('A')]) },
      { name: 'askedOf empty', enters: ['asked-of-invalid'], build: () => question(two, { askedOf: '' }) },
      { name: 'askedOf missing', enters: ['asked-of-invalid'], build: () => question(two, { askedOf: undefined }) },
      { name: 'askedOf a number', enters: ['asked-of-invalid'], build: () => question(two, { askedOf: 42 }) },
      { name: 'blocking as text', enters: ['blocking-invalid'], build: () => question(two, { blocking: 'true' }) },
      { name: 'blocking null', enters: ['blocking-invalid'], build: () => question(two, { blocking: null }) },
      { name: 'a null body', enters: ['not-an-object'], build: (): QuestionHistory => ({ kind: 'other', value: null }) },
    ],
  },
  model: questionModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: questionDriver,
  check: check(QUESTION_LAW),
  calibrations: [
    {
      name: 'five options accepted',
      law: QUESTION_LAW,
      history: { constructed: 'five options' },
      corrupt: (trace) =>
        withResult(trace, {
          ok: true,
          value: {
            body: 'Which way?',
            options: ['A', 'B', 'C', 'D', 'E'].map((label) => ({ label, reason: 'Smaller' })),
            askedOf: 'u1',
            blocking: true,
          },
        }),
    },
    {
      name: 'a label of spaces accepted',
      law: QUESTION_LAW,
      history: { constructed: 'a label of spaces' },
      corrupt: (trace) =>
        withResult(trace, {
          ok: true,
          value: {
            body: 'Which way?',
            options: [
              { label: 'A', reason: 'Smaller' },
              { label: '', reason: 'Smaller' },
            ],
            askedOf: 'u1',
            blocking: true,
          },
        }),
    },
    {
      name: 'labels compared with case',
      law: QUESTION_LAW,
      history: { constructed: 'the same label in two cases' },
      corrupt: (trace) =>
        withResult(trace, {
          ok: true,
          value: {
            body: 'Which way?',
            options: [
              { label: 'Yes', reason: 'Smaller' },
              { label: 'YES', reason: 'Smaller' },
            ],
            askedOf: 'u1',
            blocking: true,
          },
        }),
    },
    {
      name: 'blocking not defaulted',
      law: QUESTION_LAW,
      history: { constructed: 'a padded question' },
      corrupt: (trace) =>
        withResult(trace, {
          ok: true,
          value: {
            body: 'Which way?',
            options: [
              { label: 'YES', reason: 'Keeps the API' },
              { label: 'No', reason: 'Smaller' },
            ],
            askedOf: 'u1',
            blocking: false,
          },
        }),
    },
    {
      name: 'options reordered',
      law: QUESTION_LAW,
      history: { constructed: 'a padded question' },
      corrupt: (trace) =>
        withResult(trace, {
          ok: true,
          value: {
            body: 'Which way?',
            options: [
              { label: 'No', reason: 'Smaller' },
              { label: 'YES', reason: 'Keeps the API' },
            ],
            askedOf: 'u1',
            blocking: true,
          },
        }),
    },
  ],
})

const ANSWER_LAW = 'answer body'
oracleProperty({
  id: 'question-input/answer',
  owns: ['worker/issue-input.ts#parseAnswer'],
  law: {
    statement:
      "For every JSON body and every option count n from 2 to 4, parseAnswer accepts exactly the bodies with exactly one of option and body present, where option is a whole number from 0 to n − 1, returned as { option }, or body follows the comment rules, returned trimmed as { body }; refuses both or neither with 'Send exactly one of option or body', an option out of range with 'option must be a whole number from 0 to n − 1', and a body by the comment rules' messages; and never throws.",
    authority:
      "Decision by Nick (GitHub Reuzehagel), 2026-12-16, the plan on TCK-28 ('Answering: exactly one of option (an integer from 0 to n−1) or body (comment rules)'; 'both option and body are refused'); worker/issue-input.ts and worker/document-input.ts ('a field that is present must be valid'); parseComment and comment-input.oracle.test.ts for the comment rules",
    limits:
      'An option of -0 may come back as 0 or -0. The option count comes from the stored question, so only 2 to 4 is generated. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: answerArbitrary,
    runs: 300,
    fixedSeeds: [20261216],
    states: ['option', 'last-option', 'own-words', 'both', 'neither', 'option-invalid', 'text-invalid'],
    constructed: [
      { name: 'the first option', enters: ['option'], build: () => answer(3, { option: 0, extra: 'label' }) },
      { name: 'the first option as -0', enters: ['option'], build: () => answer(2, { option: -0 }) },
      { name: 'the last of four', enters: ['option', 'last-option'], build: () => answer(4, { option: 3 }) },
      { name: 'the last of two', enters: ['option', 'last-option'], build: () => answer(2, { option: 1 }) },
      { name: 'in your own words', enters: ['own-words'], build: () => answer(3, { text: ' Neither ' }) },
      { name: 'both option and body', enters: ['both'], build: () => answer(3, { option: 1, text: ' Neither ' }) },
      { name: 'a null option beside a body', enters: ['both'], build: () => answer(3, { option: null, text: ' Neither ' }) },
      { name: 'an empty body', enters: ['neither'], build: () => answer(3, {}) },
      { name: 'a null request', enters: ['neither'], build: (): AnswerHistory => ({ count: 3, body: { kind: 'other', value: null } }) },
      { name: 'one past the last option', enters: ['option-invalid'], build: () => answer(3, { option: 3 }) },
      { name: 'an option below zero', enters: ['option-invalid'], build: () => answer(3, { option: -1 }) },
      { name: 'an option with a fraction', enters: ['option-invalid'], build: () => answer(3, { option: 1.5 }) },
      { name: 'an option as text', enters: ['option-invalid'], build: () => answer(3, { option: '1' }) },
      { name: 'a blank answer', enters: ['text-invalid'], build: () => answer(3, { text: '​' }) },
      { name: 'an answer over the limit', enters: ['text-invalid'], build: () => answer(3, { text: '😀'.repeat(10_001) }) },
    ],
  },
  model: answerModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: answerDriver,
  check: check(ANSWER_LAW),
  calibrations: [
    {
      name: 'both option and body accepted',
      law: ANSWER_LAW,
      history: { constructed: 'both option and body' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { option: 1 } }),
    },
    {
      name: 'a null option read as absent',
      law: ANSWER_LAW,
      history: { constructed: 'a null option beside a body' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { body: 'Neither' } }),
    },
    {
      name: 'one past the last option accepted',
      law: ANSWER_LAW,
      history: { constructed: 'one past the last option' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { option: 3 } }),
    },
    {
      name: 'own words untrimmed',
      law: ANSWER_LAW,
      history: { constructed: 'in your own words' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { body: ' Neither ' } }),
    },
  ],
})
