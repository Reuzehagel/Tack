/*
This oracle owns the Worker's promise about comment and reaction request bodies:
what `POST` and `PATCH` on a comment store as its text and parent, and what a
reaction stores as its emoji, or the message that refuses the body. It owns
`parseComment`, `parseNewComment` and `parseReaction` in `worker/issue-input.ts`.

```ts
parseComment({ body: '  Looks good \n' }) // → ok, 'Looks good'
parseComment({ body: '😀'.repeat(10_001) }) // → refused: at most 10000 characters
parseNewComment({ body: 'Yes', parentId: 14 }) // → ok, { body: 'Yes', parentId: 14 }
parseNewComment({ body: 'Yes', parentId: 0 }) // → refused: parentId must be a comment id or null
parseReaction({ emoji: '1️⃣' }) // → ok, '1️⃣': a keycap is one emoji
parseReaction({ emoji: '👍👎' }) // → refused: two emoji are two reactions
```

Why is `☕👎` not a reaction when every character in it is an emoji? A reaction
is one emoji as people see one, and the `comment_reactions` key holds the
emoji text, so two emoji in one reaction would be a third, different reaction.
The obvious check, "only emoji characters, at most so many", lets several
through and refuses the keycaps, whose digit is not a pictograph.

Three parts decide each answer. The text: a string with something to see once
trimmed (not only spaces, control, format and default-ignorable characters),
at most 10,000 code points, stored trimmed. The parent:
absent or null for a comment, a whole number from 1 for a reply. The emoji: the
whole string is exactly one emoji on Unicode's list of recommended emoji (RGI),
as the Worker's runtime knows the list, stored as sent.

For every JSON body, `parseComment` accepts exactly the bodies whose `body` is
the text, returns it trimmed, and never throws; anything else is refused with
"body must be a non-empty string", or "body must be at most 10000 characters"
when the trimmed text is too long. For every JSON body, `parseNewComment`
accepts exactly the bodies `parseComment` accepts whose `parentId` is the
parent, returns the trimmed text and the parent (null when absent), and never
throws; a body with an invalid text and an invalid parent may be refused for
either. For every JSON body, `parseReaction` accepts exactly the bodies whose
`emoji` is one emoji, returns it unchanged, refuses everything else with "emoji
must be one emoji", and never throws. The sources are the comments on these
parsers ("text with something to see, stored trimmed", "a reply when parentId
names the comment it answers", "A reaction is one emoji"), `worker/text.ts`
("Code points, as SQLite's length() counts them"), `docs/data.md` ("limits count
code points"), `src/components/issues/emoji.ts` ("The Worker accepts any single
emoji"), and a decision by Nick (GitHub Reuzehagel), 2026-12-11: one emoji is
one RGI emoji as the Worker's runtime knows it.

The model reads the plan's fields. For the emoji it splits the text into
graphemes with `Intl.Segmenter` and asks the runtime whether the one grapheme
is on the RGI list, the list itself being the authority. A history is a body:
fields drawn from edge strings (blank, invisible, padded, each limit at and
over, astral, a lone surrogate) and other JSON values, or emoji text built from
parts (RGI emoji, keycaps, flags, families, lone skin tones, and loose parts:
joiners, variation selectors, single regional indicators, tags, unassigned
pictographs, digits). The driver sends the body as JSON text, parses it as
`request.json()` does, and records the result or the error. The check compares
it with the allowed outcomes.

Limits. Lone surrogates count as visible and as one character. Whether a
parent names a comment on the same issue is checked by the Worker. Parent ids
above 2^53 are accepted, since a whole number is all the parent rule asks.
Duplicate keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseComment, parseNewComment, parseReaction } from './issue-input'

type Json = string | number | boolean | null | string[]
// undefined: the key is absent from the body
type Slot = Json | undefined
type CommentHistory = { kind: 'object'; body: Slot; parentId: Slot; extra: string | undefined } | { kind: 'other'; value: Json | undefined }
// An emoji field built from parts, resolved into one string.
type ReactionHistory =
  | { kind: 'parts'; parts: string[]; extra: string | undefined }
  | { kind: 'object'; emoji: Slot; extra: string | undefined }
  | { kind: 'other'; value: Json | undefined }
type ReactionPlan = { kind: 'object'; emoji: Slot; extra: string | undefined } | { kind: 'other'; value: Json | undefined }

const ERR = {
  text: 'body must be a non-empty string',
  textLength: 'body must be at most 10000 characters',
  parentId: 'parentId must be a comment id or null',
  emoji: 'emoji must be one emoji',
}

// Comment texts: blank, invisible, padded, each limit at and over, astral, a lone surrogate.
const texts = [
  '',
  ' ',
  ' \n\t',
  '​',
  'ㅤ',
  '\u0085hi\u0085',
  '﻿ hi ﻿',
  '\ud800',
  '  Looks good \n',
  'Yes',
  'a',
  'x'.repeat(10_000),
  'x'.repeat(10_001),
  ` ${'x'.repeat(10_000)} `,
  '😀'.repeat(10_000),
  '😀'.repeat(10_001),
  '\ud800'.repeat(10_001),
]
const otherJson = fc.constantFrom<Json>(null, true, false, 0, 42, -1.5, ['x'], [])
const textSlot = fc.option(
  fc.oneof(
    { arbitrary: fc.constantFrom(...texts), weight: 4 },
    { arbitrary: fc.string({ unit: 'binary', maxLength: 6 }), weight: 2 },
    { arbitrary: otherJson, weight: 1 },
  ),
  { nil: undefined, freq: 6 },
)
// Parent ids: whole numbers from 1, and the near misses around them.
const parentSlot = fc.option(fc.oneof(fc.integer({ min: 1, max: 30 }), fc.constantFrom<Json>(null, 0, -1, 1.5, '14', true, [], 1e21, 2 ** 53 + 2)), {
  nil: undefined,
  freq: 3,
})
// '__proto__' and 'toString' are keys a body can carry that shadow prototype names.
const extraKey = (other: string) => fc.option(fc.constantFrom('id', '__proto__', 'toString', other), { nil: undefined })
const otherBody = fc.record({ kind: fc.constant('other' as const), value: fc.option(otherJson, { nil: undefined }) })

const commentArbitrary = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('object' as const), body: textSlot, parentId: parentSlot, extra: extraKey('emoji') }), weight: 6 },
  { arbitrary: otherBody, weight: 1 },
) as fc.Arbitrary<CommentHistory>

// Emoji parts: whole RGI emoji (the picker's kind, keycaps, flags, families, skin tones, tag flags), and loose parts that
// build or break one.
const rgiParts = ['👍', '👎', '👍🏽', '❤️', '😀', '🎉', '☕', '🔟', '🦰', '1️⃣', '#️⃣', '*️⃣', '🇳🇱', '🇧🇪', '👨‍👩‍👧‍👦', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '👩🏻‍❤️‍💋‍👨🏼', '🏽']
const looseParts = ['❤', '©', '™', '‍', '️', '⃣', '🇳', '🇱', '\u{E0067}', '\u{E007F}', '\u{1FAFF}', '\u{1F02C}', '1', '#', 'o', 'k', ' ', '\ud800']
const part = fc.oneof({ arbitrary: fc.constantFrom(...rgiParts), weight: 3 }, { arbitrary: fc.constantFrom(...looseParts), weight: 2 })
const reactionArbitrary = fc.oneof(
  {
    arbitrary: fc.record({ kind: fc.constant('parts' as const), parts: fc.array(part, { minLength: 1, maxLength: 4 }), extra: extraKey('body') }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      emoji: fc.option(fc.oneof(fc.string({ unit: 'binary', maxLength: 4 }), otherJson), { nil: undefined }),
      extra: extraKey('body'),
    }),
    weight: 1,
  },
  { arbitrary: otherBody, weight: 1 },
) as fc.Arbitrary<ReactionHistory>

// The grammar's resolver, not the model: joins the emoji parts into the field's text.
const resolveReaction = (history: ReactionHistory): ReactionPlan =>
  history.kind === 'parts' ? { kind: 'object', emoji: history.parts.join(''), extra: history.extra } : history

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function requestText(fields: Record<string, Slot>, kind: 'object' | 'other', value?: Json, extraKey?: string): string | undefined {
  if (kind === 'other') return value === undefined ? undefined : JSON.stringify(value)
  const entries = Object.entries(fields)
    .filter(([, field]) => field !== undefined)
    .map(([key, field]) => `${JSON.stringify(key)}:${JSON.stringify(field)}`)
  if (extraKey !== undefined) entries.push(`${JSON.stringify(extraKey)}:99`)
  return `{${entries.join(',')}}`
}
const send = (text: string | undefined): unknown => (text === undefined ? undefined : JSON.parse(text))

type Outcome = { ok: true; value: unknown } | { ok: false; error: string }
type Expected = { allowed: Outcome[]; states: string[] }

const codePoints = (text: string) => [...text].length
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)
// The text rule. The body field is read only from a plain JSON object; '__proto__' and the like are its own keys.
function textOutcome(history: CommentHistory): Outcome {
  const raw = history.kind === 'object' ? history.body : undefined
  if (typeof raw !== 'string' || blank(raw.trim())) return { ok: false, error: ERR.text }
  return codePoints(raw.trim()) <= 10_000 ? { ok: true, value: raw.trim() } : { ok: false, error: ERR.textLength }
}
function textStates(history: CommentHistory, outcome: Outcome): string[] {
  if (outcome.ok) return history.kind === 'object' && outcome.value !== history.body ? ['accepted', 'trimmed'] : ['accepted']
  if (outcome.error === ERR.textLength) return ['too-long']
  return history.kind === 'object' && typeof history.body === 'string' ? ['blank'] : ['not-text']
}

function commentModel(history: CommentHistory): Expected {
  const outcome = textOutcome(history)
  return { allowed: [outcome], states: textStates(history, outcome) }
}

// The parent rule: absent or null is a comment; a reply names a whole number from 1.
function newCommentModel(history: CommentHistory): Expected {
  const text = textOutcome(history)
  const raw = history.kind === 'object' ? history.parentId : undefined
  const parentOk = raw === undefined || raw === null || (typeof raw === 'number' && Number.isInteger(raw) && raw > 0)
  if (text.ok && parentOk) {
    const parentId = raw ?? null
    return { allowed: [{ ok: true, value: { body: text.value, parentId } }], states: [parentId === null ? 'top-level' : 'reply'] }
  }
  // Which invalid field a refusal names is not stated, so each is allowed.
  const allowed: Outcome[] = [...(text.ok ? [] : [text]), ...(parentOk ? [] : [{ ok: false as const, error: ERR.parentId }])]
  return { allowed, states: [...(parentOk ? [] : ['parent-invalid']), ...(text.ok ? [] : ['text-invalid'])] }
}

// One emoji: the text is one grapheme, and the runtime's RGI list holds it. The list is the authority (Nick's decision).
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })
const rgi = /^\p{RGI_Emoji}$/v
const isRgi = (text: string) => rgi.test(text)
function reactionModel(plan: ReactionPlan): Expected {
  const raw = plan.kind === 'object' ? plan.emoji : undefined
  if (typeof raw !== 'string') return { allowed: [{ ok: false, error: ERR.emoji }], states: ['not-text'] }
  const pieces = [...graphemes.segment(raw)].map((piece) => piece.segment)
  if (pieces.length === 1 && isRgi(raw))
    return { allowed: [{ ok: true, value: raw }], states: /⃣/u.test(raw) ? ['one-emoji', 'keycap'] : ['one-emoji'] }
  const states = pieces.length > 1 && pieces.every(isRgi) ? ['several-emoji'] : pieces.length === 1 ? ['not-an-emoji'] : ['other-text']
  return { allowed: [{ ok: false, error: ERR.emoji }], states }
}

// The driver: the real parser, on the body a Worker would read.
function commentDriver(parse: (body: unknown) => unknown) {
  return (history: CommentHistory, observe: (checkpoint: string, value: unknown) => void) => {
    const text =
      history.kind === 'object'
        ? requestText({ body: history.body, parentId: history.parentId }, 'object', undefined, history.extra)
        : requestText({}, 'other', history.value)
    try {
      observe('result', parse(send(text)))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  }
}
function reactionDriver(plan: ReactionPlan, observe: (checkpoint: string, value: unknown) => void) {
  const text = plan.kind === 'object' ? requestText({ emoji: plan.emoji }, 'object', undefined, plan.extra) : requestText({}, 'other', plan.value)
  try {
    observe('result', parseReaction(send(text)))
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
const comment = (body: Slot, parentId: Slot = undefined, extraKey: string | undefined = undefined): CommentHistory => ({
  kind: 'object',
  body,
  parentId,
  extra: extraKey,
})
const emoji = (...parts: string[]): ReactionHistory => ({ kind: 'parts', parts, extra: undefined })

const COMMENT_LAW = 'comment text'
oracleProperty({
  id: 'comment-input/comment',
  owns: ['worker/issue-input.ts#parseComment'],
  law: {
    statement:
      "For every JSON body, parseComment accepts exactly the bodies whose body is a string with something to see once trimmed and at most 10000 code points once trimmed, returns it trimmed, refuses the rest with 'body must be a non-empty string' (or 'body must be at most 10000 characters' when only the length fails), and never throws.",
    authority:
      "worker/issue-input.ts comment on parseComment ('text with something to see, stored trimmed') and its error messages; worker/text.ts ('Code points, as SQLite's length() counts them'); docs/data.md ('limits count code points')",
    limits: 'Lone surrogates count as visible and as one character. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: commentArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['accepted', 'trimmed', 'blank', 'too-long', 'not-text'],
    constructed: [
      { name: 'padded comment', enters: ['accepted', 'trimmed'], build: () => comment('  Looks good \n', undefined, 'id') },
      { name: 'byte order marks around the text', enters: ['accepted', 'trimmed'], build: () => comment('﻿ hi ﻿') },
      { name: 'ten thousand emoji', enters: ['accepted'], build: () => comment('😀'.repeat(10_000)) },
      { name: 'padded to one over the limit', enters: ['accepted', 'trimmed'], build: () => comment(` ${'x'.repeat(10_000)} `) },
      { name: 'one emoji over the limit', enters: ['too-long'], build: () => comment('😀'.repeat(10_001)) },
      { name: 'an invisible comment', enters: ['blank'], build: () => comment('​') },
      { name: 'a body that is a number', enters: ['not-text'], build: () => comment(42) },
      { name: 'a null body', enters: ['not-text'], build: (): CommentHistory => ({ kind: 'other', value: null }) },
    ],
  },
  model: commentModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: commentDriver(parseComment),
  check: check(COMMENT_LAW),
  calibrations: [
    {
      name: 'text stored untrimmed',
      law: COMMENT_LAW,
      history: { constructed: 'padded comment' },
      corrupt: (trace) => withResult(trace, { ok: true, value: '  Looks good \n' }),
    },
    {
      name: 'limit counted in UTF-16 units',
      law: COMMENT_LAW,
      history: { constructed: 'ten thousand emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.textLength }),
    },
    {
      name: 'invisible text accepted',
      law: COMMENT_LAW,
      history: { constructed: 'an invisible comment' },
      corrupt: (trace) => withResult(trace, { ok: true, value: '​' }),
    },
  ],
})

const NEW_COMMENT_LAW = 'new comment body'
oracleProperty({
  id: 'comment-input/new-comment',
  owns: ['worker/issue-input.ts#parseNewComment'],
  law: {
    statement:
      'For every JSON body, parseNewComment accepts exactly the bodies parseComment accepts whose parentId is absent, null or a whole number from 1, returns the trimmed text and the parent (null when absent), refuses the rest with the message of one invalid field, and never throws.',
    authority:
      "worker/issue-input.ts comment on parseNewComment ('a reply when parentId names the comment it answers') and its error messages; src/data/activity.ts (sends { body, parentId }, parentId null for a comment); the comment text law above",
    limits:
      'Which invalid field a refusal names is open. Whether the parent names a comment on the same issue is checked by the Worker. Ids above 2^53 are accepted.',
  },
  histories: {
    arbitrary: commentArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['top-level', 'reply', 'parent-invalid', 'text-invalid'],
    constructed: [
      { name: 'a comment', enters: ['top-level'], build: () => comment(' Yes ') },
      { name: 'a comment with a null parent', enters: ['top-level'], build: () => comment('Yes', null) },
      { name: 'a reply', enters: ['reply'], build: () => comment('Yes', 14) },
      { name: 'a reply past 2^53', enters: ['reply'], build: () => comment('Yes', 2 ** 53 + 2) },
      { name: 'parent zero', enters: ['parent-invalid'], build: () => comment('Yes', 0) },
      { name: 'parent as text', enters: ['parent-invalid'], build: () => comment('Yes', '14') },
      { name: 'parent with a fraction', enters: ['parent-invalid'], build: () => comment('Yes', 1.5) },
      { name: 'parent below zero', enters: ['parent-invalid'], build: () => comment('Yes', -1) },
      { name: 'parent true', enters: ['parent-invalid'], build: () => comment('Yes', true) },
      { name: 'a blank reply', enters: ['text-invalid'], build: () => comment(' ', 14) },
      { name: 'blank text and a bad parent', enters: ['text-invalid', 'parent-invalid'], build: () => comment(' ', '14') },
    ],
  },
  model: newCommentModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: commentDriver(parseNewComment),
  check: check(NEW_COMMENT_LAW),
  calibrations: [
    {
      name: 'reply loses its parent',
      law: NEW_COMMENT_LAW,
      history: { constructed: 'a reply' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { body: 'Yes', parentId: null } }),
    },
    {
      name: 'parent zero accepted',
      law: NEW_COMMENT_LAW,
      history: { constructed: 'parent zero' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { body: 'Yes', parentId: 0 } }),
    },
    {
      name: 'reply text untrimmed',
      law: NEW_COMMENT_LAW,
      history: { constructed: 'a comment' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { body: ' Yes ', parentId: null } }),
    },
  ],
})

const REACTION_LAW = 'one emoji'
oracleProperty({
  id: 'comment-input/reaction',
  owns: ['worker/issue-input.ts#parseReaction'],
  law: {
    statement:
      "For every JSON body, parseReaction accepts exactly the bodies whose emoji is one RGI emoji (one grapheme on Unicode's list of recommended emoji, as the runtime knows it), returns it unchanged, refuses the rest with 'emoji must be one emoji', and never throws.",
    authority:
      "worker/issue-input.ts comment on parseReaction ('A reaction is one emoji'); src/components/issues/emoji.ts ('The Worker accepts any single emoji'); migrations/0009_comment_reactions.sql (the emoji text is part of the key); Decision by Nick (GitHub Reuzehagel), 2026-12-11: one emoji is one RGI emoji as the Worker's runtime knows it",
    limits:
      "The RGI list is the runtime's, so an emoji newer than the Worker's Unicode version is refused until the runtime knows it. Duplicate keys are not generated.",
  },
  histories: {
    arbitrary: reactionArbitrary,
    runs: 300,
    fixedSeeds: [20261211],
    states: ['one-emoji', 'keycap', 'several-emoji', 'not-an-emoji', 'other-text', 'not-text'],
    constructed: [
      { name: 'thumbs up', enters: ['one-emoji'], build: () => emoji('👍') },
      { name: 'a family', enters: ['one-emoji'], build: () => emoji('👨‍👩‍👧‍👦') },
      { name: 'a kiss with skin tones', enters: ['one-emoji'], build: () => emoji('👩🏻‍❤️‍💋‍👨🏼') },
      { name: 'a flag from two letters', enters: ['one-emoji'], build: () => emoji('🇳', '🇱') },
      { name: 'a keycap', enters: ['one-emoji', 'keycap'], build: () => emoji('1️⃣') },
      { name: 'a keycap from its parts', enters: ['one-emoji', 'keycap'], build: () => emoji('#', '️', '⃣') },
      { name: 'two emoji', enters: ['several-emoji'], build: () => emoji('☕', '👎') },
      { name: 'two flags', enters: ['several-emoji'], build: () => emoji('🇳🇱', '🇧🇪') },
      { name: 'a heart with no emoji style', enters: ['not-an-emoji'], build: () => emoji('❤') },
      { name: 'two emoji joined', enters: ['not-an-emoji'], build: () => emoji('👍', '‍', '👎') },
      { name: 'an unassigned pictograph', enters: ['not-an-emoji'], build: () => emoji('\u{1FAFF}') },
      { name: 'a letter before an emoji', enters: ['other-text'], build: () => emoji('1', '👍') },
      { name: 'the word ok', enters: ['other-text'], build: () => emoji('o', 'k') },
      { name: 'no emoji field', enters: ['not-text'], build: (): ReactionHistory => ({ kind: 'object', emoji: undefined, extra: 'body' }) },
    ],
  },
  resolve: resolveReaction,
  model: reactionModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: reactionDriver,
  check: check(REACTION_LAW),
  calibrations: [
    {
      name: 'keycap refused',
      law: REACTION_LAW,
      history: { constructed: 'a keycap' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.emoji }),
    },
    {
      name: 'two emoji accepted',
      law: REACTION_LAW,
      history: { constructed: 'two emoji' },
      corrupt: (trace) => withResult(trace, { ok: true, value: '☕👎' }),
    },
    {
      name: 'plain heart accepted',
      law: REACTION_LAW,
      history: { constructed: 'a heart with no emoji style' },
      corrupt: (trace) => withResult(trace, { ok: true, value: '❤' }),
    },
  ],
})
