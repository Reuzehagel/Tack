/*
This oracle owns the Worker's promise about document request bodies: every body
that `POST /api/documents` or `PATCH /api/documents/:id` receives is turned into
the columns the database stores, or refused with a message naming a field. It
owns `parseDocumentFields`, `parseNewDocument` and `parseDocumentPatch` in
`worker/document-input.ts`.

```ts
parseNewDocument(undefined) // → ok, { title: 'Untitled', content: '', icon: null, color: null }: no body at all
parseNewDocument(null) // → refused: Body must be a JSON object
parseNewDocument({ title: '  Roadmap ', color: 'blue' }) // → ok, { title: 'Roadmap', content: '', icon: null, color: 'blue' }
parseDocumentPatch({ icon: 'not-a-known-icon', color: null }) // → ok, as sent: an unknown icon is the plain page, null is gray
parseDocumentPatch({ content: '', authorId: 'alan' }) // → ok, { content: '' }: unknown fields are ignored
parseDocumentPatch({ authorId: 'alan' }) // → refused: Nothing to update
parseDocumentPatch({ title: '👨‍👩‍👧'.repeat(41) }) // → refused: 205 characters, as code points count
parseDocumentPatch({ edit: { old: ' a ', new: 'b' } }) // → ok, { edit: { old: ' a ', new: 'b' } }: one passage, as sent
parseDocumentPatch({ content: '', edit: { new: 'b' } }) // → refused: Give content or edit, not both
```

What does a new document made from JSON `null` get? A request with no body, or
with text that is not JSON, reaches the parser as `undefined` and makes an
Untitled document; `null` is a body, and like every body that is not an object
it is refused, as the issue parsers refuse it.

Three parts decide each answer. The body gate: a plain JSON object, or for a
new document no body at all. The field rules: a title with something to see
once trimmed (JavaScript's trim), at most 200 characters; content, any string of
at most 100,000 characters, kept as sent; an icon, null or a name of 1 to 40
lowercase letters, digits and hyphens, known to the app or not; a color, null
(gray) or one of the five. Characters are code points. The fill: a new document
gets "Untitled", empty content, no icon and no color for what it leaves out; a
patch needs one known field.

For every JSON body, `parseDocumentPatch` returns exactly the known fields that
were present when all are valid and there is one, and otherwise refuses it with
the body message, "Nothing to update", or the message of one invalid field; it
never throws. For every JSON body or none, `parseNewDocument` returns the same
fields filled in, or refuses it as the patch would; it never throws. The sources
are the comments in `worker/document-input.ts` ("Unknown fields are ignored; a
field that is present must be valid", "A new document may come with nothing",
"one it doesn't know shows as the plain page", "null is gray"),
`migrations/0005_document_icon_and_editor.sql` ("NULL is gray" and the color
CHECK), `worker/text.ts` ("Code points, as SQLite's length() counts them"), `docs/app.md`
("A new document starts as 'Untitled'"), and a decision by Nick (GitHub Reuzehagel),
2026-12-11: a JSON null body is refused; title and content limits count code
points; a title with nothing to see is refused; titles are trimmed with
JavaScript's trim; an icon name is 1 to 40 of a-z, 0-9 and "-", known or not;
when several fields are invalid any of their messages may come back.

A patch can also change one passage instead of sending the whole content
(TCK-24): `edit` is an object whose `new` is text of at most 100,000 code points
and whose `old`, when sent, is text with something in it, `{ new }` alone adding
a paragraph. Both are kept exactly as sent, `old` only when it was sent. With
`content` in the same body it is refused, a refusal that counts as one more
invalid field. On a new document `edit` is an unknown field, ignored. Decision
by Nick (GitHub Reuzehagel), 2026-12-19.

The model reads the history's fields and predicts the set of allowed outcomes.
The driver sends the body as JSON text and parses it as `request.json()` does
(no body becomes `undefined`, as in `readJson`), calls production, and records
the result or the error. The check passes when the result is in the set.

Limits. Lone surrogates count as visible and as one character. Whether the icon
name is in the app's list is the icon oracle's concern
(`src/components/documents/document-icon.oracle.test.tsx`). Duplicate keys are
not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseDocumentPatch, parseNewDocument } from './document-input'

type Json = string | number | boolean | null | string[]
// undefined: the key is absent from the body
type Slot = Json | undefined
// An edit as a client writes it; undefined leaves the key out. note is a key inside it that means nothing.
type EditBody = { old: Slot; new: Slot; note: number | undefined }
type ObjectBody = { kind: 'object'; title: Slot; content: Slot; icon: Slot; color: Slot; edit: EditBody | Slot; extra: string | undefined }
// value undefined: the request has no body, or text that is not JSON
type OtherBody = { kind: 'other'; value: Json | undefined }
type History = ObjectBody | OtherBody

const FIELDS = ['title', 'content', 'icon', 'color'] as const
type Field = (typeof FIELDS)[number]

// From the color CHECK in migrations/0005_document_icon_and_editor.sql, not from production.
const COLORS = ['blue', 'purple', 'green', 'orange', 'red']
const ERR = {
  body: 'Body must be a JSON object',
  title: 'title must be a non-empty string',
  titleLength: 'title must be at most 200 characters',
  content: 'content must be a string',
  contentLength: 'content must be at most 100000 characters',
  icon: 'icon must be an icon name or null',
  color: `color must be one of ${COLORS.join(', ')}, or null`,
  nothing: 'Nothing to update',
  edit: 'edit must be { old, new }: new a string, old left out or a non-empty string',
  editLength: 'edit.new must be at most 100000 characters',
  contentAndEdit: 'Give content or edit, not both',
}

const family = '👨‍👩‍👧'
const titles = [
  '',
  ' ',
  '\t\n',
  '​',
  ' ​ ',
  'ㅤ',
  '­',
  '️',
  '\u0085',
  '​a',
  '\ud800',
  '  Roadmap ',
  'Notes',
  'x'.repeat(200),
  'x'.repeat(201),
  ` ${'x'.repeat(200)} `,
  '😀'.repeat(200),
  '😀'.repeat(201),
  family.repeat(40),
  family.repeat(41),
]
const contents = ['', '   ', '​', '  pad  ', '# Plan', 'x'.repeat(100_000), 'x'.repeat(100_001), '😀'.repeat(100_000), '😀'.repeat(100_001)]
const icons = [
  'rocket-launch',
  'document',
  'not-a-known-icon',
  '-',
  '0',
  'x'.repeat(40),
  'x'.repeat(41),
  'constructor',
  '',
  'Rocket',
  'rocket launch',
  'rocket_launch',
  'rocket-launch\n',
  'é',
  '__proto__',
]
// One shared empty list: fc.constantFrom takes an object back only as the same reference.
const EMPTY: string[] = []
const otherJson = fc.constantFrom<Json>(null, true, 0, 42, ['blue'], EMPTY)
const slot = (values: Json[]) =>
  fc.option(
    fc.oneof(
      { arbitrary: fc.constantFrom(...values), weight: 4 },
      { arbitrary: fc.string({ unit: 'binary', maxLength: 4 }), weight: 1 },
      { arbitrary: otherJson, weight: 1 },
    ),
    { nil: undefined, freq: 3 },
  )
// Edits: old left out, empty, padded, astral, a lone surrogate or not text; new at and over the limit in code points
// (50,001 emoji are 100,002 UTF-16 units but 50,001 characters), empty, or not text; or an edit that is not an object.
// Left out three times in four, so the other fields still get bodies of their own.
const editText = (extra: Json[]) =>
  fc.oneof(fc.constant(undefined), fc.constantFrom<Json>(...extra, '', ' ', 'a', '  pad  ', '😀', '\ud800'), otherJson)
const editSlot = fc.oneof(
  { arbitrary: fc.constant(undefined), weight: 3 },
  {
    arbitrary: fc.oneof(
      {
        arbitrary: fc.record({
          old: editText(['x'.repeat(100_001)]),
          new: editText(['x'.repeat(100_000), 'x'.repeat(100_001), '😀'.repeat(50_001), '😀'.repeat(100_000), '😀'.repeat(100_001)]),
          note: fc.option(fc.constant(1), { nil: undefined }),
        }),
        weight: 4,
      },
      { arbitrary: otherJson, weight: 1 },
    ),
    weight: 1,
  },
)

const arbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('object' as const),
      title: slot(titles),
      content: slot(contents),
      icon: slot([null, ...icons]),
      color: slot([null, ...COLORS, 'gray', 'Blue', ' blue', 'pink', '']),
      edit: editSlot,
      // '__proto__' and 'constructor' are keys a body can carry that shadow prototype names.
      extra: fc.option(fc.constantFrom('authorId', '__proto__', 'constructor', 'id'), { nil: undefined }),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.record({
      kind: fc.constant('other' as const),
      value: fc.option(fc.constantFrom<Json>(null, 'x', 42, true, EMPTY), { nil: undefined }),
    }),
    weight: 1,
  },
) as fc.Arbitrary<History>

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function requestText(history: History): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const entries = [...FIELDS, 'edit' as const]
    .filter((field) => history[field] !== undefined)
    .map((field) => `${JSON.stringify(field)}:${JSON.stringify(history[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

type Outcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }
type Option = { value: unknown } | { error: string }
type Expected = { allowed: Outcome[]; states: string[] }

const codePoints = (text: string) => [...text].length
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)
// An icon name, by Nick's decision: 1 to 40 lowercase letters, digits and hyphens, known to the app or not.
const isIconName = (name: string) =>
  name.length >= 1 && name.length <= 40 && [...name].every((c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '-')

// The field rules: what each present field becomes.
function fieldOption(field: Field, raw: Json): Option {
  switch (field) {
    case 'title':
      if (typeof raw !== 'string' || blank(raw.trim())) return { error: ERR.title }
      return codePoints(raw.trim()) <= 200 ? { value: raw.trim() } : { error: ERR.titleLength }
    case 'content':
      if (typeof raw !== 'string') return { error: ERR.content }
      return codePoints(raw) <= 100_000 ? { value: raw } : { error: ERR.contentLength }
    case 'icon':
      return raw === null || (typeof raw === 'string' && isIconName(raw)) ? { value: raw } : { error: ERR.icon }
    case 'color':
      return raw === null || (typeof raw === 'string' && COLORS.includes(raw)) ? { value: raw } : { error: ERR.color }
  }
}

// A patch's edit: an object whose new is text within the content's limit and whose old, when sent, is text with
// something in it; both kept exactly as sent, and old only when sent.
function editOption(raw: Json | EditBody): Option {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { error: ERR.edit }
  const { old, new: text } = raw
  if (typeof text !== 'string' || !(old === undefined || (typeof old === 'string' && old !== ''))) return { error: ERR.edit }
  if (codePoints(text) > 100_000) return { error: ERR.editLength }
  return { value: old === undefined ? { new: text } : { old, new: text } }
}

function model(call: 'new' | 'patch', history: History): Expected {
  if (history.kind === 'other' && !(call === 'new' && history.value === undefined))
    return { allowed: [{ ok: false, error: ERR.body }], states: ['not-an-object'] }
  const fields: Array<readonly [string, Option]> =
    history.kind === 'object'
      ? FIELDS.filter((field) => history[field] !== undefined).map((field) => [field, fieldOption(field, history[field] as Json)] as const)
      : []
  // On a new document edit is an unknown field. On a patch it is known, and content with it sets the text both ways,
  // a refusal that counts as one more invalid field.
  if (call === 'patch' && history.kind === 'object' && history.edit !== undefined) {
    fields.push(['edit', editOption(history.edit)])
    if (history.content !== undefined) fields.push(['edit', { error: ERR.contentAndEdit }])
  }
  const errors = fields.flatMap(([, option]) => ('error' in option ? [option.error] : []))
  // Which invalid field a refusal names is open (Nick's decision), so each is allowed.
  if (errors.length > 0) return { allowed: [...new Set(errors)].map((error) => ({ ok: false, error })), states: ['field-invalid'] }
  const value = Object.fromEntries(fields.map(([field, option]) => [field, (option as { value: unknown }).value]))
  if (call === 'patch')
    return fields.length === 0
      ? { allowed: [{ ok: false, error: ERR.nothing }], states: ['nothing-to-update'] }
      : { allowed: [{ ok: true, value }], states: ['accepted'] }
  const states = history.kind === 'other' ? ['no-body', 'accepted'] : fields.length < FIELDS.length ? ['filled', 'accepted'] : ['accepted']
  return { allowed: [{ ok: true, value: { title: 'Untitled', content: '', icon: null, color: null, ...value } }], states }
}

// The driver: the real parser, on the body a Worker would read.
function driver(call: 'new' | 'patch') {
  return (history: History, observe: (checkpoint: string, value: unknown) => void) => {
    const text = requestText(history)
    const body: unknown = text === undefined ? undefined : JSON.parse(text)
    try {
      observe('result', call === 'new' ? parseNewDocument(body) : parseDocumentPatch(body))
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
  kind: 'object',
  title: undefined,
  content: undefined,
  icon: undefined,
  color: undefined,
  edit: undefined,
  extra: undefined,
  ...fields,
})
const withResult = (trace: ReadonlyArray<Observation>, value: Outcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value } : observation))

const PATCH_LAW = 'document patch body'
oracleProperty({
  id: 'document-input/patch',
  owns: ['worker/document-input.ts#parseDocumentPatch'],
  law: {
    statement:
      'For every JSON body, parseDocumentPatch returns exactly the known fields that were present (title trimmed; edit an object whose new is text of at most 100,000 code points and whose old, when sent, is non-empty text, both kept as sent) when all of them pass the field rules and there is at least one, refuses a body with content and edit as one more invalid field, refuses the rest with the body message, Nothing to update, or the message of one invalid field, and never throws.',
    authority:
      "worker/document-input.ts comments ('Unknown fields are ignored; a field that is present must be valid', 'one it doesn't know shows as the plain page', 'null is gray') and error messages; migrations/0005_document_icon_and_editor.sql color CHECK ('NULL is gray'); worker/text.ts; Decision by Nick (GitHub Reuzehagel), 2026-12-11: limits count code points; a title with nothing to see is refused; titles are trimmed with JavaScript's trim; an icon name is 1 to 40 of a-z, 0-9 and '-', known or not; any invalid field's message may come back. Decision by Nick (GitHub Reuzehagel), 2026-12-19: a patch takes edit ({ old, new }: new text within the content's limit, old left out or non-empty text, both kept as sent) as a known field; content with edit is refused",
    limits:
      'Lone surrogates count as visible and as one character. Whether the app lists the icon name is the icon oracle’s concern. Duplicate keys are not generated. Whether edit.old occurs once in the content, and whether the edited content fits, is checked by the Worker in SQL.',
  },
  histories: {
    arbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: ['accepted', 'field-invalid', 'nothing-to-update', 'not-an-object'],
    constructed: [
      { name: 'unknown icon and gray', enters: ['accepted'], build: () => only({ icon: 'not-a-known-icon', color: null }) },
      { name: 'empty content with an unknown field', enters: ['accepted'], build: () => only({ content: '', extra: 'authorId' }) },
      { name: 'padded title', enters: ['accepted'], build: () => only({ title: '  Roadmap ' }) },
      { name: 'title padded to one over the limit', enters: ['accepted'], build: () => only({ title: ` ${'x'.repeat(200)} ` }) },
      { name: 'two hundred emoji', enters: ['accepted'], build: () => only({ title: '😀'.repeat(200) }) },
      { name: 'invisible character kept at the start', enters: ['accepted'], build: () => only({ title: '​a' }) },
      { name: 'content at the limit in emoji', enters: ['accepted'], build: () => only({ content: '😀'.repeat(100_000) }) },
      { name: 'icon at forty characters', enters: ['accepted'], build: () => only({ icon: 'x'.repeat(40) }) },
      { name: 'only an unknown field', enters: ['nothing-to-update'], build: () => only({ extra: '__proto__' }) },
      { name: 'forty-one families', enters: ['field-invalid'], build: () => only({ title: family.repeat(41) }) },
      { name: 'an invisible title', enters: ['field-invalid'], build: () => only({ title: ' ​ ' }) },
      { name: 'content one over the limit', enters: ['field-invalid'], build: () => only({ content: 'x'.repeat(100_001) }) },
      { name: 'content that is null', enters: ['field-invalid'], build: () => only({ content: null }) },
      { name: 'an icon with a capital', enters: ['field-invalid'], build: () => only({ icon: 'Rocket' }) },
      { name: 'icon at forty-one characters', enters: ['field-invalid'], build: () => only({ icon: 'x'.repeat(41) }) },
      { name: 'gray by name', enters: ['field-invalid'], build: () => only({ color: 'gray' }) },
      { name: 'every field invalid', enters: ['field-invalid'], build: () => only({ title: '', content: 42, icon: 'Rocket', color: 'pink' }) },
      { name: 'an array body', enters: ['not-an-object'], build: (): History => ({ kind: 'other', value: EMPTY }) },
      // Each edit case alone, so no other field's message can stand in for it.
      { name: 'replace a passage', enters: ['accepted'], build: () => only({ edit: { old: '  pad  ', new: '', note: 1 } }) },
      { name: 'add a paragraph', enters: ['accepted'], build: () => only({ edit: { old: undefined, new: 'a', note: undefined } }) },
      { name: 'an edit and a title', enters: ['accepted'], build: () => only({ title: 'Notes', edit: { old: 'a', new: ' ', note: undefined } }) },
      {
        name: 'an edit of 50,001 emoji',
        enters: ['accepted'],
        build: () => only({ edit: { old: undefined, new: '😀'.repeat(50_001), note: undefined } }),
      },
      {
        name: 'an edit one over the limit',
        enters: ['field-invalid'],
        build: () => only({ edit: { old: 'a', new: 'x'.repeat(100_001), note: undefined } }),
      },
      { name: 'an edit with an empty old', enters: ['field-invalid'], build: () => only({ edit: { old: '', new: 'a', note: undefined } }) },
      { name: 'an edit with no new', enters: ['field-invalid'], build: () => only({ edit: { old: 'a', new: undefined, note: undefined } }) },
      { name: 'an edit that is null', enters: ['field-invalid'], build: () => only({ edit: null }) },
      {
        name: 'content and an edit',
        enters: ['field-invalid'],
        build: () => only({ content: '', edit: { old: undefined, new: 'a', note: undefined } }),
      },
    ],
  },
  model: (history) => model('patch', history),
  reached: (_history, _trace, expected) => expected.states,
  driver: driver('patch'),
  check: check(PATCH_LAW),
  calibrations: [
    {
      name: 'title stored untrimmed',
      law: PATCH_LAW,
      history: { constructed: 'padded title' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { title: '  Roadmap ' } }),
    },
    {
      name: 'unknown field kept',
      law: PATCH_LAW,
      history: { constructed: 'empty content with an unknown field' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { content: '', authorId: 99 } }),
    },
    {
      name: 'limit counted in UTF-16 units',
      law: PATCH_LAW,
      history: { constructed: 'two hundred emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.titleLength }),
    },
    {
      name: 'empty patch accepted',
      law: PATCH_LAW,
      history: { constructed: 'only an unknown field' },
      corrupt: (trace) => withResult(trace, { ok: true, value: {} }),
    },
    {
      name: 'gray stored by name',
      law: PATCH_LAW,
      history: { constructed: 'gray by name' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { color: 'gray' } }),
    },
    {
      name: 'edit old trimmed',
      law: PATCH_LAW,
      history: { constructed: 'replace a passage' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { edit: { old: 'pad', new: '' } } }),
    },
    {
      name: 'edit limit counted in UTF-16 units',
      law: PATCH_LAW,
      history: { constructed: 'an edit of 50,001 emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.editLength }),
    },
    {
      name: 'content and edit both kept',
      law: PATCH_LAW,
      history: { constructed: 'content and an edit' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { content: '', edit: { new: 'a' } } }),
    },
  ],
})

const NEW_LAW = 'new document body'
oracleProperty({
  id: 'document-input/new',
  owns: ['worker/document-input.ts#parseNewDocument'],
  law: {
    statement:
      "For every JSON body or none, parseNewDocument returns the fields a patch would return, with title 'Untitled', empty content, no icon and no color for those left out; it refuses a body that is not a plain object (JSON null included) or has an invalid field, as the patch would, and never throws.",
    authority:
      'worker/document-input.ts comment (\'A new document may come with nothing: it starts as "Untitled", empty, with the plain page icon\'); docs/app.md (\'A new document starts as "Untitled"\'); the document patch law; Decision by Nick (GitHub Reuzehagel), 2026-12-11: a JSON null body is refused, only a missing body makes an empty document',
    limits: 'Text that is not JSON reaches the parser as no body, as readJson gives it. Lone surrogates count as visible and as one character.',
  },
  histories: {
    arbitrary,
    runs: 200,
    fixedSeeds: [20261211],
    states: ['accepted', 'filled', 'no-body', 'field-invalid', 'not-an-object'],
    constructed: [
      { name: 'no body', enters: ['no-body', 'accepted'], build: (): History => ({ kind: 'other', value: undefined }) },
      { name: 'a null body', enters: ['not-an-object'], build: (): History => ({ kind: 'other', value: null }) },
      { name: 'a text body', enters: ['not-an-object'], build: (): History => ({ kind: 'other', value: 'x' }) },
      { name: 'only an unknown field', enters: ['filled', 'accepted'], build: () => only({ extra: 'id' }) },
      { name: 'a padded title and a color', enters: ['filled', 'accepted'], build: () => only({ title: '  Roadmap ', color: 'blue' }) },
      {
        name: 'every field given',
        enters: ['accepted'],
        build: () => only({ title: 'Notes', content: '# Plan', icon: 'rocket-launch', color: 'red' }),
      },
      { name: 'icon and color cleared', enters: ['filled', 'accepted'], build: () => only({ icon: null, color: null }) },
      { name: 'a null title', enters: ['field-invalid'], build: () => only({ title: null }) },
      // edit is a patch's field: on a new document it is unknown, even one a patch would refuse.
      {
        name: 'an edit on a new document',
        enters: ['filled', 'accepted'],
        build: () => only({ content: 'a', edit: { old: '', new: 'a', note: undefined } }),
      },
    ],
  },
  model: (history) => model('new', history),
  reached: (_history, _trace, expected) => expected.states,
  driver: driver('new'),
  check: check(NEW_LAW),
  calibrations: [
    {
      name: 'null body makes a document',
      law: NEW_LAW,
      history: { constructed: 'a null body' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { title: 'Untitled', content: '', icon: null, color: null } }),
    },
    {
      name: 'no body refused',
      law: NEW_LAW,
      history: { constructed: 'no body' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.body }),
    },
    {
      name: 'color left out of the fill',
      law: NEW_LAW,
      history: { constructed: 'only an unknown field' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { title: 'Untitled', content: '', icon: null } }),
    },
    {
      name: 'edit refused on a new document',
      law: NEW_LAW,
      history: { constructed: 'an edit on a new document' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.contentAndEdit }),
    },
  ],
})
