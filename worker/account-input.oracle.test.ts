/*
This oracle owns the Worker's promise about account request bodies: every body
that `PATCH /api/account` or `POST /api/account/password` receives becomes the
values the route saves or checks, or is refused with a message. It owns
`parseAccountPatch` and `parsePasswordChange` in `worker/account-input.ts`.

```ts
parseAccountPatch({ name: '  Ada King ' }) // → ok, { name: 'Ada King' }
parseAccountPatch({ avatarUrl: ' HTTPS://x.com/a.png ' }) // → ok, { avatarUrl: 'HTTPS://x.com/a.png' }: trimmed, never rewritten
parseAccountPatch({ avatarUrl: 'http://x.com/a.png' }) // → refused: only https
parseAccountPatch({ avatarUrl: `https://x.com/${'😀'.repeat(1986)}` }) // → ok: 2000 characters, as code points count
parsePasswordChange({ currentPassword: '', newPassword: ' twelve chars ' }) // → ok, both exactly as sent
parsePasswordChange({ newPassword: 'x' }) // → refused: currentPassword and newPassword are required
```

How long is a picture URL? The page says "at most 2000 characters", and in Tack
a character is a code point (`worker/text.ts`), so a URL whose path is emoji
may be twice as long in JavaScript's `length` and still fit. A new password is
the exception: it counts as `pnpm add-user` counts it, JavaScript's `length`,
so a password one tool accepts the other accepts too.

Three parts decide each answer. The body gate: a patch needs a plain JSON
object; a password change reads its two fields from whatever came, and
anything that isn't an object has neither. The field rules: a name is a string
with something to see once trimmed (JavaScript's trim), at most 80 characters;
a picture is null, or a string that, trimmed, the WHATWG URL parser reads with
the scheme https, at most 2000 characters; a current password is any string;
a new password is a string of 12 to 1000 UTF-16 units. The fill: a patch keeps
only the known fields that came and needs one of them; a password change
returns both strings untouched.

For every JSON body or none, `parseAccountPatch` returns exactly the known
fields that came, name and picture trimmed, when all pass the field rules and
there is one, and otherwise refuses with the body message, "Nothing to update",
or the message of one invalid field; it never throws. For every JSON body or
none, `parsePasswordChange` returns both passwords as sent when both are
strings and the new one is 12 to 1000 units long, refuses with "currentPassword
and newPassword are required" when either is not a string, and otherwise with
the message for a password too short or too long; it never throws. The sources
are the comments in `worker/account-input.ts` ("Unknown fields are ignored; a
field that is present must be valid", "Only https", "Same minimum as `pnpm
add-user`"), `docs/data.md` (1–80 characters, something visible; an https URL
up to 2000 characters, or null; 12 characters or more), `worker/text.ts`, and
decisions Nick (GitHub Reuzehagel) left to the agent, 2026-12-12: limits on a
name and a picture count code points; a picture URL is any text the WHATWG
parser reads as https, kept as sent once trimmed; when both fields of a patch
are invalid either message may come back; password lengths count UTF-16 units,
as `pnpm add-user` does; passwords are never trimmed, and an empty current
password passes the parser (the route then finds it wrong).

The model reads the history's fields and predicts the set of allowed outcomes.
For the scheme it asks the platform's WHATWG URL parser, the standard's own
implementation, not production's code. The driver sends the body as JSON text
and parses it as `request.json()` does (no body becomes `undefined`, as in
`readJson`), calls production, and records the result or the error. The check
passes when the result is in the set.

Limits. Lone surrogates count as visible and as one character. Control
characters the URL parser skips (a newline inside, U+0001 in front) stay in
the saved text; a browser reads that text as the same URL. Duplicate keys are
not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseAccountPatch, parsePasswordChange } from './account-input'

type Json = string | number | boolean | null | string[]
// undefined: the key is absent from the body
type Slot = Json | undefined
// value undefined: the request has no body, or text that is not JSON
type OtherBody = { kind: 'other'; value: Json | undefined }
type PatchBody = { kind: 'object'; name: Slot; avatarUrl: Slot; extra: string | undefined }
type PasswordBody = { kind: 'object'; currentPassword: Slot; newPassword: Slot; extra: string | undefined }
type PatchHistory = PatchBody | OtherBody
type PasswordHistory = PasswordBody | OtherBody

const ERR = {
  body: 'Body must be a JSON object',
  name: 'name must be a non-empty string',
  nameLength: 'name must be at most 80 characters',
  avatarUrl: 'avatarUrl must be an https URL of at most 2000 characters, or null',
  nothing: 'Nothing to update',
  required: 'currentPassword and newPassword are required',
  short: 'Use a new password of at least 12 characters.',
  long: 'Use a new password of at most 1000 characters.',
}

const family = '👨‍👩‍👧'
const names = [
  '',
  ' ',
  '\t\n',
  '​',
  ' ​ ',
  'ㅤ',
  '­',
  '️',
  '\u0085a',
  '​a',
  '\ud800',
  '  Ada King ',
  'Ada',
  'x'.repeat(80),
  'x'.repeat(81),
  ` ${'x'.repeat(80)} `,
  '😀'.repeat(80),
  '😀'.repeat(81),
  family.repeat(16),
  family.repeat(17),
]
const host = 'https://x.com/'
const urls = [
  'https://example.com/ada.png',
  '  https://x.com/a.png ',
  'HTTPS://x.com/a',
  'https:x',
  'https://',
  'https://x.com:99999/',
  'http://x.com/a.png',
  'HTTP://x.com',
  'ftp://x.com',
  'wss://x.com',
  '//x.com/a',
  'not a url',
  '',
  '   ',
  'javascript:alert(1)',
  'data:image/png;base64,AA',
  'https://x.com/a b',
  '\u0001https://x.com',
  'https://exa\nmple.com',
  'https://[::1]/',
  host + 'a'.repeat(2000 - host.length),
  host + 'a'.repeat(2001 - host.length),
  ` ${host}${'a'.repeat(2000 - host.length)} `,
  host + '😀'.repeat(2000 - host.length),
  host + '😀'.repeat(2001 - host.length),
]
const passwords = [
  '',
  ' ',
  'a',
  ' a ',
  'x',
  'wrong',
  'x'.repeat(11),
  'x'.repeat(12),
  ' xxxxxxxxxx ',
  'correct horse battery staple',
  'x'.repeat(1000),
  'x'.repeat(1001),
  '😀'.repeat(6),
  `${'😀'.repeat(5)}x`,
  '😀'.repeat(500),
  `${'😀'.repeat(500)}x`,
]
// One shared empty list: fc.constantFrom takes an object back only as the same reference.
const EMPTY: string[] = []
const otherJson = fc.constantFrom<Json>(null, true, 0, 42, ['https://x.com/a.png'], EMPTY)
const slot = (values: Json[]) =>
  fc.option(
    fc.oneof(
      { arbitrary: fc.constantFrom(...values), weight: 4 },
      { arbitrary: fc.string({ unit: 'binary', maxLength: 4 }), weight: 1 },
      { arbitrary: otherJson, weight: 1 },
    ),
    { nil: undefined, freq: 3 },
  )
// '__proto__' and 'constructor' are keys a body can carry that shadow prototype names.
const extra = fc.option(fc.constantFrom('email', 'passwordHash', '__proto__', 'constructor'), { nil: undefined })
const other = fc.record({
  kind: fc.constant('other' as const),
  value: fc.option(fc.constantFrom<Json>(null, 'x', 42, true, EMPTY), { nil: undefined }),
})

const patchArbitrary = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('object' as const), name: slot(names), avatarUrl: slot([null, ...urls]), extra }), weight: 6 },
  { arbitrary: other, weight: 1 },
) as fc.Arbitrary<PatchHistory>
const passwordArbitrary = fc.oneof(
  {
    arbitrary: fc.record({ kind: fc.constant('object' as const), currentPassword: slot(passwords), newPassword: slot(passwords), extra }),
    weight: 6,
  },
  { arbitrary: other, weight: 1 },
) as fc.Arbitrary<PasswordHistory>

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it.
function requestText(history: PatchHistory | PasswordHistory, fields: readonly string[]): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const slots = history as unknown as Record<string, Slot>
  const entries = fields.filter((field) => slots[field] !== undefined).map((field) => `${JSON.stringify(field)}:${JSON.stringify(slots[field])}`)
  if (history.extra !== undefined) entries.push(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}

type Outcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }
type Option = { value: unknown } | { error: string }
type Expected = { allowed: Outcome[]; states: string[] }

const codePoints = (text: string) => [...text].length
// Text with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const blank = (text: string) => /^[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u.test(text)
// The WHATWG URL Standard's reading of the text, by the platform's own parser.
const isHttps = (text: string) => URL.parse(text)?.protocol === 'https:'

// The field rules for a patch: what each present field becomes.
function patchOption(field: 'name' | 'avatarUrl', raw: Json): Option {
  if (field === 'name') {
    if (typeof raw !== 'string' || blank(raw.trim())) return { error: ERR.name }
    return codePoints(raw.trim()) <= 80 ? { value: raw.trim() } : { error: ERR.nameLength }
  }
  if (raw === null) return { value: null }
  return typeof raw === 'string' && isHttps(raw.trim()) && codePoints(raw.trim()) <= 2000 ? { value: raw.trim() } : { error: ERR.avatarUrl }
}

const PATCH_FIELDS = ['name', 'avatarUrl'] as const
function patchModel(history: PatchHistory): Expected {
  if (history.kind === 'other') return { allowed: [{ ok: false, error: ERR.body }], states: ['not-an-object'] }
  const fields = PATCH_FIELDS.filter((field) => history[field] !== undefined).map(
    (field) => [field, patchOption(field, history[field] as Json)] as const,
  )
  const errors = fields.flatMap(([, option]) => ('error' in option ? [option.error] : []))
  // Which invalid field a refusal names is left open, so each is allowed.
  if (errors.length > 0)
    return {
      allowed: errors.map((error) => ({ ok: false, error })),
      states: errors.length > 1 ? ['field-invalid', 'both-invalid'] : ['field-invalid'],
    }
  if (fields.length === 0) return { allowed: [{ ok: false, error: ERR.nothing }], states: ['nothing-to-update'] }
  return {
    allowed: [{ ok: true, value: Object.fromEntries(fields.map(([field, option]) => [field, (option as { value: unknown }).value])) }],
    states: ['accepted'],
  }
}

function passwordModel(history: PasswordHistory): Expected {
  const currentPassword = history.kind === 'object' ? history.currentPassword : undefined
  const newPassword = history.kind === 'object' ? history.newPassword : undefined
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string')
    return { allowed: [{ ok: false, error: ERR.required }], states: ['not-strings'] }
  // JavaScript's length, as `pnpm add-user` counts a password.
  if (newPassword.length < 12) return { allowed: [{ ok: false, error: ERR.short }], states: ['too-short'] }
  if (newPassword.length > 1000) return { allowed: [{ ok: false, error: ERR.long }], states: ['too-long'] }
  return { allowed: [{ ok: true, value: { currentPassword, newPassword } }], states: ['accepted'] }
}

// The driver: the real parser, on the body a Worker would read.
function driver<H extends PatchHistory | PasswordHistory>(parse: (body: unknown) => unknown, fields: readonly string[]) {
  return (history: H, observe: (checkpoint: string, value: unknown) => void) => {
    const text = requestText(history, fields)
    const body: unknown = text === undefined ? undefined : JSON.parse(text)
    try {
      observe('result', parse(body))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  }
}

// The check: the observed result is one of the allowed outcomes.
function check<H>(law: string) {
  return (_history: H, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const result = observations.find((observation) => observation.checkpoint === 'result')?.value
    if (expected.allowed.length === 1) return differs('result', law, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', law, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', law, { actual: result, expected: expected.allowed })
  }
}

const patch = (fields: Partial<PatchBody>): PatchHistory => ({ kind: 'object', name: undefined, avatarUrl: undefined, extra: undefined, ...fields })
const change = (fields: Partial<PasswordBody>): PasswordHistory => ({
  kind: 'object',
  currentPassword: undefined,
  newPassword: undefined,
  extra: undefined,
  ...fields,
})
const withResult = (trace: ReadonlyArray<Observation>, value: Outcome) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value } : observation))

const PATCH_LAW = 'account patch body'
oracleProperty({
  id: 'account-input/patch',
  owns: ['worker/account-input.ts#parseAccountPatch'],
  law: {
    statement:
      'For every JSON body or none, parseAccountPatch returns exactly the known fields that came (name and avatarUrl trimmed) when all pass the field rules and there is at least one, refuses the rest with the body message, Nothing to update, or the message of one invalid field, and never throws. A name has something visible and at most 80 code points; an avatarUrl is null or text the WHATWG URL parser reads as https, at most 2000 code points, kept as sent once trimmed.',
    authority:
      "worker/account-input.ts comments ('Unknown fields are ignored; a field that is present must be valid', 'Only https') and error messages; docs/data.md (name 1–80 characters, something visible; avatarUrl an https URL up to 2000 characters, or null); worker/text.ts ('Characters as people count them'); decisions Nick (GitHub Reuzehagel) left to the agent, 2026-12-12: name and picture limits count code points; a picture URL is any text the WHATWG parser reads as https, kept as sent once trimmed with JavaScript's trim; when both fields are invalid either message may come back",
    limits:
      'Lone surrogates count as visible and as one character. Control characters the URL parser skips stay in the saved text. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: patchArbitrary,
    runs: 200,
    fixedSeeds: [20261212],
    states: ['accepted', 'field-invalid', 'both-invalid', 'nothing-to-update', 'not-an-object'],
    constructed: [
      { name: 'padded name', enters: ['accepted'], build: () => patch({ name: '  Ada King ' }) },
      { name: 'name padded around eighty', enters: ['accepted'], build: () => patch({ name: ` ${'x'.repeat(80)} ` }) },
      { name: 'eighty emoji', enters: ['accepted'], build: () => patch({ name: '😀'.repeat(80) }) },
      { name: 'sixteen families', enters: ['accepted'], build: () => patch({ name: family.repeat(16) }) },
      { name: 'invisible character kept at the start', enters: ['accepted'], build: () => patch({ name: '​a' }) },
      { name: 'picture cleared, unknown field', enters: ['accepted'], build: () => patch({ avatarUrl: null, extra: 'passwordHash' }) },
      { name: 'padded capital HTTPS', enters: ['accepted'], build: () => patch({ avatarUrl: '  https://x.com/a.png ' }) },
      { name: 'scheme in capitals', enters: ['accepted'], build: () => patch({ avatarUrl: 'HTTPS://x.com/a' }) },
      { name: 'https with no slashes', enters: ['accepted'], build: () => patch({ avatarUrl: 'https:x' }) },
      { name: 'picture at two thousand', enters: ['accepted'], build: () => patch({ avatarUrl: ` ${host}${'a'.repeat(2000 - host.length)} ` }) },
      { name: 'picture at two thousand in emoji', enters: ['accepted'], build: () => patch({ avatarUrl: host + '😀'.repeat(2000 - host.length) }) },
      { name: 'name and picture', enters: ['accepted'], build: () => patch({ name: 'Ada', avatarUrl: 'https://example.com/ada.png' }) },
      { name: 'only an unknown field', enters: ['nothing-to-update'], build: () => patch({ extra: '__proto__' }) },
      { name: 'an invisible name', enters: ['field-invalid'], build: () => patch({ name: ' ​ ' }) },
      { name: 'eighty-one emoji', enters: ['field-invalid'], build: () => patch({ name: '😀'.repeat(81) }) },
      { name: 'seventeen families', enters: ['field-invalid'], build: () => patch({ name: family.repeat(17) }) },
      { name: 'a null name', enters: ['field-invalid'], build: () => patch({ name: null }) },
      { name: 'an http picture', enters: ['field-invalid'], build: () => patch({ avatarUrl: 'http://x.com/a.png' }) },
      { name: 'a javascript picture', enters: ['field-invalid'], build: () => patch({ avatarUrl: 'javascript:alert(1)' }) },
      { name: 'https with no host', enters: ['field-invalid'], build: () => patch({ avatarUrl: 'https://' }) },
      { name: 'a blank picture', enters: ['field-invalid'], build: () => patch({ avatarUrl: '   ' }) },
      { name: 'a number for a picture', enters: ['field-invalid'], build: () => patch({ avatarUrl: 42 }) },
      { name: 'picture one over', enters: ['field-invalid'], build: () => patch({ avatarUrl: host + 'a'.repeat(2001 - host.length) }) },
      { name: 'picture one over in emoji', enters: ['field-invalid'], build: () => patch({ avatarUrl: host + '😀'.repeat(2001 - host.length) }) },
      { name: 'a good name and an http picture', enters: ['field-invalid'], build: () => patch({ name: 'Ada', avatarUrl: 'http://x.com/a.png' }) },
      { name: 'both fields invalid', enters: ['field-invalid', 'both-invalid'], build: () => patch({ name: '', avatarUrl: 'HTTP://x.com' }) },
      { name: 'a null body', enters: ['not-an-object'], build: (): PatchHistory => ({ kind: 'other', value: null }) },
      { name: 'no body', enters: ['not-an-object'], build: (): PatchHistory => ({ kind: 'other', value: undefined }) },
      { name: 'an array body', enters: ['not-an-object'], build: (): PatchHistory => ({ kind: 'other', value: EMPTY }) },
    ],
  },
  model: patchModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: driver<PatchHistory>(parseAccountPatch, PATCH_FIELDS),
  check: check<PatchHistory>(PATCH_LAW),
  calibrations: [
    {
      name: 'name saved untrimmed',
      law: PATCH_LAW,
      history: { constructed: 'padded name' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { name: '  Ada King ' } }),
    },
    {
      name: 'name limit counted in UTF-16 units',
      law: PATCH_LAW,
      history: { constructed: 'eighty emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.nameLength }),
    },
    {
      name: 'picture rewritten as its href',
      law: PATCH_LAW,
      history: { constructed: 'scheme in capitals' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { avatarUrl: 'https://x.com/a' } }),
    },
    {
      name: 'picture limit counted in UTF-16 units',
      law: PATCH_LAW,
      history: { constructed: 'picture at two thousand in emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.avatarUrl }),
    },
    {
      name: 'http picture accepted',
      law: PATCH_LAW,
      history: { constructed: 'an http picture' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { avatarUrl: 'http://x.com/a.png' } }),
    },
    {
      name: 'unknown field kept',
      law: PATCH_LAW,
      history: { constructed: 'picture cleared, unknown field' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { avatarUrl: null, passwordHash: 99 } }),
    },
    {
      name: 'empty patch accepted',
      law: PATCH_LAW,
      history: { constructed: 'only an unknown field' },
      corrupt: (trace) => withResult(trace, { ok: true, value: {} }),
    },
  ],
})

const PASSWORD_FIELDS = ['currentPassword', 'newPassword'] as const
const PASSWORD_LAW = 'password change body'
oracleProperty({
  id: 'account-input/password',
  owns: ['worker/account-input.ts#parsePasswordChange'],
  law: {
    statement:
      'For every JSON body or none, parsePasswordChange returns currentPassword and newPassword exactly as sent when both are strings and newPassword is 12 to 1000 UTF-16 units long; it refuses with "currentPassword and newPassword are required" when either is not a string (or the body is not an object), and otherwise with the too-short or too-long message, and never throws.',
    authority:
      "worker/account-input.ts comment ('Same minimum as `pnpm add-user`, counted as it counts (JavaScript's length). The cap keeps a huge body from costing a long hash') and error messages; docs/data.md ('12 characters or more, as pnpm add-user asks'); scripts/add-user.ts (password.length < 12); decisions Nick (GitHub Reuzehagel) left to the agent, 2026-12-12: password lengths count UTF-16 units, as pnpm add-user does; passwords are never trimmed; an empty current password passes the parser and the route finds it wrong",
    limits: 'Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: passwordArbitrary,
    runs: 200,
    fixedSeeds: [20261212],
    states: ['accepted', 'not-strings', 'too-short', 'too-long'],
    constructed: [
      { name: 'empty current password', enters: ['accepted'], build: () => change({ currentPassword: '', newPassword: 'x'.repeat(12) }) },
      {
        name: 'padded passwords',
        enters: ['accepted'],
        build: () => change({ currentPassword: ' a ', newPassword: ' xxxxxxxxxx ', extra: 'email' }),
      },
      { name: 'six emoji', enters: ['accepted'], build: () => change({ currentPassword: 'wrong', newPassword: '😀'.repeat(6) }) },
      { name: 'a thousand units', enters: ['accepted'], build: () => change({ currentPassword: 'a', newPassword: '😀'.repeat(500) }) },
      { name: 'eleven units', enters: ['too-short'], build: () => change({ currentPassword: 'a', newPassword: `${'😀'.repeat(5)}x` }) },
      { name: 'an empty new password', enters: ['too-short'], build: () => change({ currentPassword: 'a', newPassword: '' }) },
      { name: 'a thousand and one units', enters: ['too-long'], build: () => change({ currentPassword: 'a', newPassword: `${'😀'.repeat(500)}x` }) },
      { name: 'no current password, a short new one', enters: ['not-strings'], build: () => change({ newPassword: 'x' }) },
      {
        name: 'a number for the current password',
        enters: ['not-strings'],
        build: () => change({ currentPassword: 42, newPassword: 'x'.repeat(12) }),
      },
      { name: 'a null new password', enters: ['not-strings'], build: () => change({ currentPassword: 'a', newPassword: null }) },
      { name: 'a null body', enters: ['not-strings'], build: (): PasswordHistory => ({ kind: 'other', value: null }) },
      { name: 'no body', enters: ['not-strings'], build: (): PasswordHistory => ({ kind: 'other', value: undefined }) },
      { name: 'a text body', enters: ['not-strings'], build: (): PasswordHistory => ({ kind: 'other', value: 'x' }) },
    ],
  },
  model: passwordModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: driver<PasswordHistory>(parsePasswordChange, PASSWORD_FIELDS),
  check: check<PasswordHistory>(PASSWORD_LAW),
  calibrations: [
    {
      name: 'passwords trimmed',
      law: PASSWORD_LAW,
      history: { constructed: 'padded passwords' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { currentPassword: 'a', newPassword: 'xxxxxxxxxx' } }),
    },
    {
      name: 'empty current password refused',
      law: PASSWORD_LAW,
      history: { constructed: 'empty current password' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.required }),
    },
    {
      name: 'length counted in code points',
      law: PASSWORD_LAW,
      history: { constructed: 'six emoji' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.short }),
    },
    {
      name: 'length checked before the fields',
      law: PASSWORD_LAW,
      history: { constructed: 'no current password, a short new one' },
      corrupt: (trace) => withResult(trace, { ok: false, error: ERR.short }),
    },
    {
      name: 'cap one too high',
      law: PASSWORD_LAW,
      history: { constructed: 'a thousand and one units' },
      corrupt: (trace) => withResult(trace, { ok: true, value: { currentPassword: 'a', newPassword: `${'😀'.repeat(500)}x` } }),
    },
  ],
})
