/*
This oracle owns the Worker's promise about the bodies that make an account
without a session: the email that `POST /api/invites` and `POST /api/setup`
read, and the name and password that `POST /api/setup` and `POST /api/join`
read, become the values the route saves, or are refused with a message. It owns
`parseEmail` and `parseNewAccount` in `worker/account-input.ts`.

```ts
parseEmail({ email: '  Ada@Tack.test ' }) // → ok, { email: 'Ada@Tack.test' }: trimmed, case kept
parseEmail({ email: 'ada\u200b@tack.test' }) // → refused: a character with nothing to see
parseEmail({ email: `${'😀'.repeat(252)}@b` }) // → ok: 254 characters, as code points count
parseNewAccount({ name: ' Ada ', password: ' twelve chars ' }) // → ok, { name: 'Ada', password: ' twelve chars ' }
parseNewAccount(accepted.value) // → accepted again, the same, when accepted is ok
```

Which addresses look like another? ada@tack.test with U+200B after ada reads as
ada@tack.test, yet the users table compares it as a different address, so an
invite to it would make a second account that passes for Ada's. So an address
refuses every character with nothing to see, by the Unicode properties that
decide whether a name is visible: the zero-width joiner inside a family emoji
too, and U+0085, which JavaScript's trim leaves in place. A byte-order mark at
either end never gets that far: JavaScript's trim takes U+FEFF.

Three parts decide each answer. The body gate: a body that isn't an object has
no fields, so the field's own message comes back, as for a password change.
The address: trimmed with JavaScript's trim, then one @ with something on each
side, nothing invisible anywhere, and at most 254 code points. The account: a
name by the account's name rule (something visible once trimmed, at most 80
code points) and a password by the new-password rule (12 to 1000 UTF-16 units,
never trimmed); every other field is ignored.

For every JSON body or none, `parseEmail` returns the trimmed email, case and
all, when the address rule holds, and otherwise refuses with "That doesn't look
like an email address."; it never throws. For every JSON body or none,
`parseNewAccount` returns the trimmed name and the password as sent when both
pass, and otherwise refuses with the message of a field that fails (the name's,
"password is required", or the too-short or too-long one), either one when both
fail; it never throws. For every body either parser accepts, parsing the result
again accepts it unchanged. The sources are `scripts/add-user.ts` (it trims the
email, takes `/^[^\s@]+@[^\s@]+$/` with that message, requires a name and 12
characters), the account oracle's adopted rules for a name and a new password
(decisions 2026-12-12), `worker/text.ts`, and decisions by Nick (GitHub
Reuzehagel), 2026-12-13: an email is at most 254 code points; it refuses the
characters `visible()` treats as invisible; when the name and the password both
fail either message may come back; a body that isn't an object reads as one
with no fields.

The model reads the history's fields and predicts the set of allowed outcomes:
invisibility by Unicode property, the address by splitting on @, lengths by
code points or units, not production's pattern. The driver sends the body as
JSON text, parses it as `request.json()` does (no body becomes `undefined`, as
in `readJson`), calls production, records the result, and when it is accepted
records what parsing its value again gives. The check passes when the result
is in the allowed set and a second parse gives back the first.

Limits. Lone surrogates count as visible and as one character. The address
rule is the whole check: nothing about domains, dots or RFC 5322 (`a@b`
passes). Duplicate keys are not generated.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, violation, type Observation, type Verdict } from '@tanstack/oracles'
import { parseEmail, parseNewAccount } from './account-input'

type Json = string | number | boolean | null | string[]
// undefined: the key is absent from the body
type Slot = Json | undefined
// value undefined: the request has no body, or text that is not JSON
type OtherBody = { kind: 'other'; value: Json | undefined }
type EmailBody = { kind: 'object'; email: Slot; extra: string | undefined }
type AccountBody = { kind: 'object'; name: Slot; password: Slot; extra: string | undefined }
type EmailHistory = EmailBody | OtherBody
type AccountHistory = AccountBody | OtherBody
type ReparseHistory = { parser: 'email'; body: EmailHistory } | { parser: 'account'; body: AccountHistory }

const ERR = {
  email: "That doesn't look like an email address.",
  name: 'name must be a non-empty string',
  nameLength: 'name must be at most 80 characters',
  required: 'password is required',
  short: 'Use a password of at least 12 characters.',
  long: 'Use a password of at most 1000 characters.',
}

const family = '👨‍👩‍👧'
const local252 = 'a'.repeat(252)
const emails = [
  'a@b',
  '  Ada@Tack.test \n',
  'ADA@TACK.TEST',
  'ñandú@ejemplo.es',
  '﻿a@b﻿',
  '\ud800@b',
  'a@b@c',
  '@b',
  'a@',
  '@',
  'ab',
  '',
  '   ',
  'a b@c',
  'a b@c',
  'a​@c',
  '​a@c',
  'a@c\u0085',
  'a­@c',
  `${family}@b`,
  'a\u0001@b',
  `${local252}@b`,
  `${local252}a@b`,
  ` ${local252}@b `,
  `${'😀'.repeat(252)}@b`,
  `${'😀'.repeat(253)}@b`,
]
const names = ['', ' ', '​', ' ​ ', '\u0085a', '​a', '\ud800', '  Ada King ', 'Ada', 'x'.repeat(80), 'x'.repeat(81), '😀'.repeat(80), '😀'.repeat(81)]
const passwords = [
  '',
  ' ',
  'x',
  'x'.repeat(11),
  'x'.repeat(12),
  ' xxxxxxxxxx ',
  'x'.repeat(1000),
  'x'.repeat(1001),
  '😀'.repeat(6),
  `${'😀'.repeat(5)}x`,
  '😀'.repeat(500),
  `${'😀'.repeat(500)}x`,
]

// One shared empty list: fc.constantFrom takes an object back only as the same reference.
const EMPTY: string[] = []
const otherJson = fc.constantFrom<Json>(null, true, 0, 42, ['a@b'], EMPTY)
// Short strings from the characters the address rule turns on, so random addresses meet each edge.
const addressish = fc.string({ unit: fc.constantFrom('a', 'Z', '@', ' ', ' ', '​', '﻿', '\u0085', '😀', '‍'), maxLength: 6 })
const slot = (values: Json[], also: fc.Arbitrary<Json> = fc.string({ unit: 'binary', maxLength: 4 })) =>
  fc.option(fc.oneof({ arbitrary: fc.constantFrom(...values), weight: 4 }, { arbitrary: also, weight: 2 }, { arbitrary: otherJson, weight: 1 }), {
    nil: undefined,
    freq: 3,
  })
// '__proto__' and 'constructor' shadow prototype names; the others are fields another route reads.
const extra = fc.option(fc.constantFrom('email', 'name', 'password', 'avatarUrl', 'token', '__proto__', 'constructor'), { nil: undefined })
const other = fc.record({
  kind: fc.constant('other' as const),
  value: fc.option(fc.constantFrom<Json>(null, 'a@b', 42, true, EMPTY), { nil: undefined }),
})

const emailArbitrary = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('object' as const), email: slot(emails, addressish), extra }), weight: 6 },
  { arbitrary: other, weight: 1 },
) as fc.Arbitrary<EmailHistory>
const accountArbitrary = fc.oneof(
  { arbitrary: fc.record({ kind: fc.constant('object' as const), name: slot(names), password: slot(passwords), extra }), weight: 6 },
  { arbitrary: other, weight: 1 },
) as fc.Arbitrary<AccountHistory>
const reparseArbitrary = fc.oneof(
  fc.record({ parser: fc.constant('email' as const), body: emailArbitrary }),
  fc.record({ parser: fc.constant('account' as const), body: accountArbitrary }),
) as fc.Arbitrary<ReparseHistory>

const EMAIL_FIELDS = ['email'] as const
const ACCOUNT_FIELDS = ['name', 'password'] as const

// The request text a client sends. Built by hand so '__proto__' stays an own key, as JSON.parse keeps it. The extra
// field is written first, so a known field of the same name (extra 'email' on an email body) wins, as JSON.parse
// keeps the last of two keys.
function requestText(history: EmailHistory | AccountHistory, fields: readonly string[]): string | undefined {
  if (history.kind === 'other') return history.value === undefined ? undefined : JSON.stringify(history.value)
  const slots = history as unknown as Record<string, Slot>
  const entries = fields.filter((field) => slots[field] !== undefined).map((field) => `${JSON.stringify(field)}:${JSON.stringify(slots[field])}`)
  if (history.extra !== undefined) entries.unshift(`${JSON.stringify(history.extra)}:99`)
  return `{${entries.join(',')}}`
}
const bodyOf = (text: string | undefined): unknown => (text === undefined ? undefined : JSON.parse(text))

type Outcome = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }
type Expected = { allowed: Outcome[]; states: string[] }

const codePoints = (text: string) => [...text].length
// A character with nothing to see, by Unicode property: spaces, control, format and default-ignorable characters.
const invisible = /[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/u
const blank = (text: string) => [...text].every((char) => invisible.test(char))

// A field the body carries, read the way a route reads a JSON body: only an object has fields.
function field(history: EmailHistory | AccountHistory, name: string): Slot {
  if (history.kind === 'other') return undefined
  const value = (history as unknown as Record<string, Slot>)[name]
  // An extra key of the same name counts only when the field itself is absent (JSON.parse keeps the last).
  return value === undefined && history.extra === name ? 99 : value
}

// The address rule: one @ with something on each side, nothing invisible, at most 254 code points, after JavaScript's
// trim. Decided by Nick (Reuzehagel), 2026-12-13; the trim and the single @ come from scripts/add-user.ts.
function emailModel(history: EmailHistory): Expected {
  const raw = field(history, 'email')
  const refused = (state: string): Expected => ({ allowed: [{ ok: false, error: ERR.email }], states: [state] })
  if (typeof raw !== 'string') return refused('not-a-string')
  const email = raw.trim()
  const sides = email.split('@')
  if (sides.length !== 2 || sides.includes('')) return refused('not-an-address')
  if (invisible.test(email)) return refused('invisible')
  if (codePoints(email) > 254) return refused('too-long')
  return { allowed: [{ ok: true, value: { email } }], states: ['accepted'] }
}

// The account's name rule (adopted 2026-12-12) and the new-password rule, which counts as `pnpm add-user` counts.
function accountModel(history: AccountHistory): Expected {
  const name = field(history, 'name')
  const password = field(history, 'password')
  const nameError = typeof name !== 'string' || blank(name.trim()) ? ERR.name : codePoints(name.trim()) > 80 ? ERR.nameLength : undefined
  const passwordError = typeof password !== 'string' ? ERR.required : password.length < 12 ? ERR.short : password.length > 1000 ? ERR.long : undefined
  // Which failing field a refusal names is left open (decision 2026-12-13), so each is allowed.
  const errors = [nameError, passwordError].filter((error) => error !== undefined)
  if (errors.length > 0) {
    const state = errors.length === 2 ? 'both-invalid' : nameError ? 'name-invalid' : 'password-invalid'
    return { allowed: errors.map((error) => ({ ok: false, error })), states: [state] }
  }
  return { allowed: [{ ok: true, value: { name: (name as string).trim(), password } }], states: ['accepted'] }
}

const reparseModel = (history: ReparseHistory): Expected => (history.parser === 'email' ? emailModel(history.body) : accountModel(history.body))

// The driver: the real parser on the body a Worker would read, then on its own accepted value.
function run(parse: (body: unknown) => unknown, body: unknown, observe: (checkpoint: string, value: unknown) => void) {
  let result: unknown
  try {
    result = parse(body)
  } catch (error) {
    result = { threw: String(error) }
  }
  observe('result', result)
  if ((result as { ok?: unknown }).ok !== true) return
  try {
    observe('reparse', parse((result as { value: unknown }).value))
  } catch (error) {
    observe('reparse', { threw: String(error) })
  }
}
const parserOf = (history: ReparseHistory) => (history.parser === 'email' ? parseEmail : parseNewAccount)
const fieldsOf = (history: ReparseHistory) => (history.parser === 'email' ? EMAIL_FIELDS : ACCOUNT_FIELDS)

const read = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value

// The check for a parser's law: the observed result is one of the allowed outcomes.
function resultCheck<H>(law: string) {
  return (_history: H, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const result = read(observations, 'result')
    if (expected.allowed.length === 1) return differs('result', law, result, expected.allowed[0]) ?? pass
    return expected.allowed.some((outcome) => differs('result', law, result, outcome) === undefined)
      ? pass
      : violation('result', 'the result is none of the allowed outcomes', law, { actual: result, expected: expected.allowed })
  }
}

// The check for parsing again: an accepted result parses to itself. A refusal has nothing to parse again.
function reparseCheck(law: string) {
  return (_history: ReparseHistory, observations: ReadonlyArray<Observation>, expected: Expected): Verdict => {
    const accepted = expected.allowed.length === 1 && expected.allowed[0]!.ok
    if (!accepted) return pass
    return differs('reparse', law, read(observations, 'reparse'), read(observations, 'result')) ?? pass
  }
}

const email = (value: Slot, extraKey?: string): EmailHistory => ({ kind: 'object', email: value, extra: extraKey })
const account = (fields: Partial<AccountBody>): AccountHistory => ({
  kind: 'object',
  name: undefined,
  password: undefined,
  extra: undefined,
  ...fields,
})
const withObservation = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === checkpoint ? { ...observation, value } : observation))

const EMAIL_LAW = 'email body'
oracleProperty({
  id: 'sign-up-input/email',
  owns: ['worker/account-input.ts#parseEmail'],
  law: {
    statement:
      "For every JSON body or none, parseEmail returns the email trimmed with JavaScript's trim, case and all, when that text has exactly one @ with something on each side, no character that is White_Space, Cc, Cf or Default_Ignorable_Code_Point, and at most 254 code points; it otherwise refuses with \"That doesn't look like an email address.\", including for a body that isn't an object, and never throws.",
    authority:
      'scripts/add-user.ts (email.trim(), /^[^\\s@]+@[^\\s@]+$/, "That doesn\'t look like an email address."); worker/text.ts (visible: the same Unicode properties); decisions by Nick (GitHub Reuzehagel), 2026-12-13: an email is at most 254 code points; it refuses the characters visible() treats as invisible; a body that isn\'t an object reads as one with no fields',
    limits:
      'Lone surrogates count as visible and as one character. Nothing about domains, dots or RFC 5322 is checked. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: emailArbitrary,
    runs: 200,
    fixedSeeds: [20261213],
    states: ['accepted', 'not-a-string', 'not-an-address', 'invisible', 'too-long'],
    constructed: [
      { name: 'padded, in capitals', enters: ['accepted'], build: () => email('  Ada@Tack.test \n') },
      { name: 'no dot', enters: ['accepted'], build: () => email('a@b', 'name') },
      { name: 'accents', enters: ['accepted'], build: () => email('ñandú@ejemplo.es') },
      { name: 'byte-order marks at the ends', enters: ['accepted'], build: () => email('﻿a@b﻿') },
      { name: '254 in ASCII', enters: ['accepted'], build: () => email(` ${local252}@b `) },
      { name: '254 code points in emoji', enters: ['accepted'], build: () => email(`${'😀'.repeat(252)}@b`) },
      { name: 'an extra email key loses to the field', enters: ['accepted'], build: () => email('a@b', 'email') },
      { name: 'two @', enters: ['not-an-address'], build: () => email('a@b@c') },
      { name: 'nothing before the @', enters: ['not-an-address'], build: () => email('@b') },
      { name: 'nothing after the @', enters: ['not-an-address'], build: () => email('a@') },
      { name: 'no @', enters: ['not-an-address'], build: () => email('ab') },
      { name: 'blank', enters: ['not-an-address'], build: () => email('   ') },
      { name: 'a space inside', enters: ['invisible'], build: () => email('a b@c') },
      { name: 'a no-break space inside', enters: ['invisible'], build: () => email('a b@c') },
      { name: 'a zero-width space inside', enters: ['invisible'], build: () => email('a​@c') },
      { name: 'a zero-width space in front', enters: ['invisible'], build: () => email('​a@c') },
      { name: 'U+0085 at the end', enters: ['invisible'], build: () => email('a@c\u0085') },
      { name: 'a soft hyphen', enters: ['invisible'], build: () => email('a­@c') },
      { name: 'a family emoji', enters: ['invisible'], build: () => email(`${family}@b`) },
      { name: 'a control character', enters: ['invisible'], build: () => email('a\u0001@b') },
      { name: '255 in ASCII', enters: ['too-long'], build: () => email(`${local252}a@b`) },
      { name: '255 code points in emoji', enters: ['too-long'], build: () => email(`${'😀'.repeat(253)}@b`) },
      { name: 'a number', enters: ['not-a-string'], build: () => email(42) },
      { name: 'no email', enters: ['not-a-string'], build: () => email(undefined, 'name') },
      { name: 'only an extra email key', enters: ['not-a-string'], build: () => email(undefined, 'email') },
      { name: 'a text body', enters: ['not-a-string'], build: (): EmailHistory => ({ kind: 'other', value: 'a@b' }) },
      { name: 'no body', enters: ['not-a-string'], build: (): EmailHistory => ({ kind: 'other', value: undefined }) },
    ],
  },
  model: emailModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: (history: EmailHistory, observe) => run(parseEmail, bodyOf(requestText(history, EMAIL_FIELDS)), observe),
  check: resultCheck<EmailHistory>(EMAIL_LAW),
  calibrations: [
    {
      name: 'email lowercased',
      law: EMAIL_LAW,
      history: { constructed: 'padded, in capitals' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { email: 'ada@tack.test' } }),
    },
    {
      name: 'email kept untrimmed',
      law: EMAIL_LAW,
      history: { constructed: 'padded, in capitals' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { email: '  Ada@Tack.test \n' } }),
    },
    {
      name: 'zero-width space accepted',
      law: EMAIL_LAW,
      history: { constructed: 'a zero-width space inside' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { email: 'a​@c' } }),
    },
    {
      name: 'cap counted in UTF-16 units',
      law: EMAIL_LAW,
      history: { constructed: '254 code points in emoji' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: false, error: ERR.email }),
    },
    {
      name: 'cap one too high',
      law: EMAIL_LAW,
      history: { constructed: '255 in ASCII' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { email: `${local252}a@b` } }),
    },
  ],
})

const ACCOUNT_LAW = 'new account body'
oracleProperty({
  id: 'sign-up-input/new-account',
  owns: ['worker/account-input.ts#parseNewAccount'],
  law: {
    statement:
      'For every JSON body or none, parseNewAccount returns the name trimmed and the password exactly as sent when the name has something visible and at most 80 code points and the password is a string of 12 to 1000 UTF-16 units; it otherwise refuses with the message of a field that fails (the name\'s two, "password is required", or the too-short or too-long message), either one when both fail, ignores every other field, and never throws.',
    authority:
      "scripts/add-user.ts (a required name; password.length < 12); worker/account-input.oracle.test.ts's adopted name and new-password rules, from decisions by Nick (GitHub Reuzehagel), 2026-12-12: name limits count code points, password lengths count UTF-16 units, passwords are never trimmed; decisions by Nick (GitHub Reuzehagel), 2026-12-13: when the name and the password both fail either message may come back; a body that isn't an object reads as one with no fields",
    limits: 'Lone surrogates count as visible and as one character. Duplicate keys are not generated.',
  },
  histories: {
    arbitrary: accountArbitrary,
    runs: 200,
    fixedSeeds: [20261213],
    states: ['accepted', 'name-invalid', 'password-invalid', 'both-invalid'],
    constructed: [
      { name: 'padded name and password', enters: ['accepted'], build: () => account({ name: '  Ada King ', password: ' xxxxxxxxxx ' }) },
      { name: 'eighty emoji, six emoji', enters: ['accepted'], build: () => account({ name: '😀'.repeat(80), password: '😀'.repeat(6) }) },
      {
        name: 'a thousand units, another field',
        enters: ['accepted'],
        build: () => account({ name: 'Ada', password: '😀'.repeat(500), extra: 'email' }),
      },
      { name: 'an invisible character kept at the start', enters: ['accepted'], build: () => account({ name: '​a', password: 'x'.repeat(12) }) },
      { name: 'an invisible name', enters: ['name-invalid'], build: () => account({ name: ' ​ ', password: 'x'.repeat(12) }) },
      { name: 'eighty-one emoji', enters: ['name-invalid'], build: () => account({ name: '😀'.repeat(81), password: 'x'.repeat(12) }) },
      { name: 'no name', enters: ['name-invalid'], build: () => account({ password: 'x'.repeat(12) }) },
      { name: 'eleven units', enters: ['password-invalid'], build: () => account({ name: 'Ada', password: `${'😀'.repeat(5)}x` }) },
      { name: 'a thousand and one units', enters: ['password-invalid'], build: () => account({ name: 'Ada', password: `${'😀'.repeat(500)}x` }) },
      { name: 'a number for a password', enters: ['password-invalid'], build: () => account({ name: 'Ada', password: 42 }) },
      { name: 'no password', enters: ['password-invalid'], build: () => account({ name: 'Ada', extra: 'password' }) },
      { name: 'both too short', enters: ['both-invalid'], build: () => account({ name: '', password: 'x' }) },
      { name: 'a text body', enters: ['both-invalid'], build: (): AccountHistory => ({ kind: 'other', value: 'a@b' }) },
      { name: 'no body', enters: ['both-invalid'], build: (): AccountHistory => ({ kind: 'other', value: undefined }) },
    ],
  },
  model: accountModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: (history: AccountHistory, observe) => run(parseNewAccount, bodyOf(requestText(history, ACCOUNT_FIELDS)), observe),
  check: resultCheck<AccountHistory>(ACCOUNT_LAW),
  calibrations: [
    {
      name: 'password trimmed',
      law: ACCOUNT_LAW,
      history: { constructed: 'padded name and password' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { name: 'Ada King', password: 'xxxxxxxxxx' } }),
    },
    {
      name: 'name kept untrimmed',
      law: ACCOUNT_LAW,
      history: { constructed: 'padded name and password' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { name: '  Ada King ', password: ' xxxxxxxxxx ' } }),
    },
    {
      name: 'password counted in code points',
      law: ACCOUNT_LAW,
      history: { constructed: 'eighty emoji, six emoji' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: false, error: ERR.short }),
    },
    {
      name: 'another field kept',
      law: ACCOUNT_LAW,
      history: { constructed: 'a thousand units, another field' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: true, value: { name: 'Ada', password: '😀'.repeat(500), email: 99 } }),
    },
    {
      name: 'a body that is not an object gets the body message',
      law: ACCOUNT_LAW,
      history: { constructed: 'no body' },
      corrupt: (trace) => withObservation(trace, 'result', { ok: false, error: 'Body must be a JSON object' }),
    },
  ],
})

const REPARSE_LAW = 'parsing again'
oracleProperty({
  id: 'sign-up-input/reparse',
  owns: ['worker/account-input.ts#parseEmail', 'worker/account-input.ts#parseNewAccount'],
  law: {
    statement:
      'For every JSON body or none that parseEmail or parseNewAccount accepts, calling the same parser on the accepted value accepts it and returns the same value.',
    authority: "Decision by Nick (GitHub Reuzehagel), 2026-12-13: a parser's accepted value parses again to itself",
    limits: 'Duplicate keys are not generated. Refused bodies have nothing to parse again.',
  },
  histories: {
    arbitrary: reparseArbitrary,
    runs: 200,
    fixedSeeds: [20261213],
    states: ['accepted'],
    measured: ['not-a-string', 'not-an-address', 'invisible', 'too-long', 'name-invalid', 'password-invalid', 'both-invalid'],
    constructed: [
      { name: 'a padded email', enters: ['accepted'], build: (): ReparseHistory => ({ parser: 'email', body: email('  Ada@Tack.test \n') }) },
      { name: 'trimmed byte-order marks', enters: ['accepted'], build: (): ReparseHistory => ({ parser: 'email', body: email('﻿a@b﻿') }) },
      {
        name: 'a padded name and password',
        enters: ['accepted'],
        build: (): ReparseHistory => ({ parser: 'account', body: account({ name: '  Ada King ', password: ' xxxxxxxxxx ' }) }),
      },
    ],
  },
  model: reparseModel,
  reached: (_history, _trace, expected) => expected.states,
  driver: (history: ReparseHistory, observe) => run(parserOf(history), bodyOf(requestText(history.body, fieldsOf(history))), observe),
  check: reparseCheck(REPARSE_LAW),
  calibrations: [
    {
      name: 'second parse trims the password',
      law: REPARSE_LAW,
      history: { constructed: 'a padded name and password' },
      corrupt: (trace) => withObservation(trace, 'reparse', { ok: true, value: { name: 'Ada King', password: 'xxxxxxxxxx' } }),
    },
    {
      name: 'second parse refuses',
      law: REPARSE_LAW,
      history: { constructed: 'a padded email' },
      corrupt: (trace) => withObservation(trace, 'reparse', { ok: false, error: ERR.email }),
    },
  ],
})
