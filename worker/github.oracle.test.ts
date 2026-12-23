/*
This oracle owns the GitHub webhook's trust boundary: whether a delivery is
GitHub's, and what a signed `pull_request` delivery says. It owns
`verifySignature` and `parsePullRequestEvent` in `worker/github.ts`, checked
on what they return.

```ts
verifySignature(secret, body, 'sha256=' + hmacHex) // → true: lowercase hex HMAC-SHA256 of the body's bytes under the secret
verifySignature(secret, body, 'sha256=' + hmacHex.toUpperCase()) // → false
verifySignature(secret, body, header) // → imports the secret only as a non-extractable HMAC-SHA256 verify key
parsePullRequestEvent({ action: 'labeled', … }, keys) // → ok, null: ignored
parsePullRequestEvent({ action: 'closed', pull_request: { merged: true, state: 'closed', … }, … }, keys) // → ok, state 'merged'
parsePullRequestEvent({ action: 'ready_for_review', pull_request: { draft: false, head: { sha }, user: { id }, … }, repository: { id }, … }, keys) // → ok, draft, headSha, authorId, repoId as given
parsePullRequestEvent({ …, pull_request: { title: 'Fix tck-12', head: { ref: 'tck-123-x' } } }, ['TCK']) // → keys TCK-12 and TCK-123
parsePullRequestEvent({ …, pull_request: { title: 'Shots of /issues/tck-1', body: 'TCK-95/TCK-92', head: { ref: 'nick/tck-4-x' } } }, ['TCK'])
  // → keys TCK-95, TCK-92 and TCK-4: /tck-1 is a path, but a branch name's keys count after / in any case
parsePullRequestEvent({ …, pull_request: { title: 'Agents (TCK-7)', body: 'Follow-ups: TCK-24', head: { ref: 'main' } } }, ['TCK'])
  // → keys TCK-7 and TCK-24, moves TCK-7: TCK-24 is only mentioned
parsePullRequestEvent({ …, pull_request: { title: 'Agents', body: 'Fixes: TCK-8, TCK-9 and TCK-10. Prefixes TCK-11', … } }, ['TCK'])
  // → moves TCK-8, TCK-9 and TCK-10; TCK-11 is only mentioned
```

Why does branch `tck-123-login` mention TCK-123 and not TCK-12, while
`tck-12-login` mentions TCK-12? A key is the whole run of letters and digits
before a hyphen, and the whole run after it: a search for the text `TCK-12`
finds it inside TCK-123, XTCK-12 and TCK-12a, and a case-insensitive regex
reads the Kelvin sign as a K.

Four parts decide the answers. The digest: HMAC-SHA256 of the delivery's
exact bytes under `GITHUB_WEBHOOK_SECRET`, sent as `sha256=` and lowercase
hex in `X-Hub-Signature-256`. The action: opened, edited, reopened, closed,
ready_for_review, converted_to_draft, review_requested and synchronize are
read, any other is ignored. The runs: a key is a listed project key in any
ASCII case, a hyphen and a number with no leading zero, with no letter or
digit touching either end; in the title or body, one right after `/` that
isn't in capitals is a path (`/issues/tck-1`), not a key, while a branch
name's always counts (`nick/tck-4-x`). The closing words: close, closes, closed, fix,
fixes, fixed, resolve, resolves, resolved, complete, completes and
completed, in any ASCII case, with no letter or digit touching either end.
In the body a key moves when it follows a closing word, an optional colon
and one or more spaces or tabs, or follows a moving key joined by a comma,
the word "and" or both, with only spaces or tabs around them: so "Fixes
TCK-7, TCK-8" moves both, while "Fixes TCK-7, see TCK-8" moves only TCK-7.

For every secret, body and header, `verifySignature` resolves true exactly
when the secret isn't empty and the header is `sha256=` and the digest in
lowercase hex; anything else is false, and it never throws. Each key it
imports from the secret is HMAC-SHA256, not extractable, and usable only to
verify, so the secret never becomes exportable key material. For every object
body whose `action` is a string other than the eight, the parser answers
ignored (ok, null), whatever the rest holds. For every other body, it accepts
exactly when `pull_request.number`, `pull_request.user.id` and
`repository.id` are positive integers, `title` a string, `body` a string or
null, `html_url` a string starting `https://`, `state` open or closed, `draft`
true or false, `user.login` and `repository.full_name` non-empty strings,
`head.ref` a string and `head.sha` 40 or 64 lowercase hex digits, and returns
them as given, with state `merged` when `pull_request.merged` is exactly true;
anything else is refused with one message, and it never throws. For every
title, body, branch and list of project keys, `keys` is the set of keys
written in them, in capitals, each once, in any order. For every title,
body, branch and list of project keys, `moves` is the set of those keys
written in the title or the branch name, or in the body after a closing word
or a moving key as above, in any order; every other key is only mentioned:
the pull request shows on its issue, and never changes its status. The sources are
GitHub's "Validating webhook deliveries" (the header, "sha256=", the hex
digest of the payload) and its pull_request webhook payload, and decisions by
Nick (GitHub Reuzehagel): on 2026-12-12 these five laws, uppercase hex
refused, and `merged: true` alone means merged; on 2026-12-14 the four more
actions and the ids, draft and head commit; on 2026-12-15 which keys
move (TCK-26, after Linear's closing words); on 2026-12-19 paths (TCK-99).

The model reads the digest from WebCrypto's HMAC sign, which the driver
records beside the header it sends, never from production's verify. The body
model walks the fields of the plan; the key model splits each text at every
hyphen into the runs of letters and digits on either side, code point by code
point, where production may use a regex. Bodies are built as JSON text and
parsed, so they are the shapes `request.json()` gives. The checks compare the
whole result; keys compare sorted, so their order is free and a repeat shows.

Limits. Bodies are bounded mutations of one payload shape, not every JSON
value. Duplicate JSON keys are not generated. A closing word reaches only
across spaces and tabs: a key on the next line, or wrapped in Markdown
(`**TCK-7**`, `[TCK-7](…)`, a code span), is only mentioned, and a negation
("doesn't fix TCK-7") still moves it.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, type Observation, type Verdict } from '@tanstack/oracles'
import { parsePullRequestEvent, verifySignature } from './github'
import { keysIn, movesIn } from './github-keys.oracle.model'

const DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-12: the signature, key, ignored actions, fields and keys laws, uppercase hex refused, merged: true alone means merged'
const MOVES_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-15 (TCK-26): keys in the title or branch move, and in the body only after a closing word (close, fix, resolve, complete and their -s and -d forms, no -ing) or joined to a moving key by a comma or "and" on the same line; every other key only mentions'
const PATHS_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-19 (TCK-99): in a title, body or commit message, a key right after / does not count unless it is in capitals; branch names unchanged'
const APP_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-14: ready_for_review, converted_to_draft, review_requested and synchronize are read too, and a read delivery carries the repository and author ids, draft and the head commit (40 or 64 lowercase hex digits)'

const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === checkpoint ? { ...observation, value } : observation))
const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value

// How the header is formed from the digest. The driver builds it, since the digest is async; the model never sees
// the form, only the header the driver sent.
const HEADER_FORMS = ['right', 'missing', 'sha1', 'upper', 'other-body', 'other-secret', 'space', 'cut', 'padded', 'newline', 'bare'] as const
type HeaderForm = (typeof HEADER_FORMS)[number]
type SignatureHistory = { secret: string; body: string; form: HeaderForm }
const signatureArbitrary: fc.Arbitrary<SignatureHistory> = fc.record({
  secret: fc.oneof({ arbitrary: fc.constant(''), weight: 1 }, { arbitrary: fc.string({ unit: 'binary', minLength: 1, maxLength: 12 }), weight: 6 }),
  body: fc.string({ unit: 'binary', maxLength: 40 }),
  form: fc.oneof({ arbitrary: fc.constant<HeaderForm>('right'), weight: 4 }, { arbitrary: fc.constantFrom(...HEADER_FORMS), weight: 6 }),
})

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
// WebCrypto's HMAC sign: the reference digest. An empty key has none (WebCrypto refuses it), and no header can match.
async function digest(secret: string, bytes: Uint8Array) {
  if (secret === '') return null
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, bytes))
}
async function headerFor(history: SignatureHistory, right: string | null): Promise<string | null> {
  const sig = right ?? (await digest('fallback', new TextEncoder().encode(history.body)))!
  switch (history.form) {
    case 'right':
      return `sha256=${sig}`
    case 'missing':
      return null
    case 'sha1':
      return `sha1=${sig.slice(0, 40)}`
    case 'upper':
      return `sha256=${sig.toUpperCase()}`
    case 'other-body':
      return `sha256=${await digest(history.secret || 'x', new TextEncoder().encode(`${history.body}!`))}`
    case 'other-secret':
      return `sha256=${await digest(`${history.secret}!`, new TextEncoder().encode(history.body))}`
    case 'space':
      return `sha256= ${sig}`
    case 'cut':
      return `sha256=${sig.slice(0, 63)}`
    case 'padded':
      return `sha256=${sig}0`
    case 'newline':
      return `sha256=${sig}\n`
    case 'bare':
      return sig
  }
}

const SIGNATURE_LAW = 'signature'
oracleProperty({
  id: 'github/signature',
  owns: ['worker/github.ts#verifySignature'],
  law: {
    statement:
      'For every secret, body and header, verifySignature resolves true exactly when the secret is not empty and the header is "sha256=" followed by the lowercase hex HMAC-SHA256 of the body\'s exact bytes under the secret; anything else is false, and it never throws.',
    authority: `GitHub docs, "Validating webhook deliveries" (X-Hub-Signature-256, "sha256=", the hex digest); ${DECISION}`,
    limits: 'Bodies are up to 40 code points of text, encoded as UTF-8.',
  },
  histories: {
    arbitrary: signatureArbitrary,
    runs: 100,
    fixedSeeds: [20261212],
    states: ['accepted', 'wrong-header', 'no-header', 'empty-secret'],
    constructed: [
      { name: 'right', enters: ['accepted'], build: (): SignatureHistory => ({ secret: 's3cret', body: '{"action":"opened"}', form: 'right' }) },
      { name: 'uppercase hex', enters: ['wrong-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: '{"a":1}', form: 'upper' }) },
      {
        name: 'another secret',
        enters: ['wrong-header'],
        build: (): SignatureHistory => ({ secret: 's3cret', body: '{"a":1}', form: 'other-secret' }),
      },
      { name: 'another body', enters: ['wrong-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: '{"a":1}', form: 'other-body' }) },
      { name: 'a trailing newline', enters: ['wrong-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: 'x', form: 'newline' }) },
      { name: 'one digit short', enters: ['wrong-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: 'x', form: 'cut' }) },
      { name: 'sha1', enters: ['wrong-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: 'x', form: 'sha1' }) },
      { name: 'no header', enters: ['no-header'], build: (): SignatureHistory => ({ secret: 's3cret', body: 'x', form: 'missing' }) },
      { name: 'no secret', enters: ['empty-secret'], build: (): SignatureHistory => ({ secret: '', body: 'x', form: 'right' }) },
    ],
  },
  // From the recorded inputs: the header sent and the reference digest.
  model: (history, trace) => {
    const header = observed(trace, 'header') as string | null | undefined
    const reference = observed(trace, 'digest') as string | null | undefined
    const valid = history.secret !== '' && typeof reference === 'string' && header === `sha256=${reference}`
    const states = [history.secret === '' ? 'empty-secret' : header === null ? 'no-header' : valid ? 'accepted' : 'wrong-header']
    return { valid, states }
  },
  reached: (_history, _trace, expected) => expected.states,
  driver: async (history, observe) => {
    const bytes = new TextEncoder().encode(history.body)
    const reference = await digest(history.secret, bytes)
    const header = await headerFor(history, reference)
    observe('digest', reference)
    observe('header', header)
    try {
      observe('result', await verifySignature(history.secret, bytes, header))
    } catch (error) {
      observe('result', { threw: String(error) })
    }
  },
  check: (_history, observations, expected): Verdict => differs('result', SIGNATURE_LAW, observed(observations, 'result'), expected.valid) ?? pass,
  calibrations: [
    {
      name: 'uppercase accepted',
      law: SIGNATURE_LAW,
      history: { constructed: 'uppercase hex' },
      corrupt: (trace) => withValue(trace, 'result', true),
    },
    { name: 'no secret accepted', law: SIGNATURE_LAW, history: { constructed: 'no secret' }, corrupt: (trace) => withValue(trace, 'result', true) },
    { name: 'right refused', law: SIGNATURE_LAW, history: { constructed: 'right' }, corrupt: (trace) => withValue(trace, 'result', false) },
  ],
})

// The key law. The driver watches crypto.subtle.importKey while production runs, and records each key it asks for:
// its algorithm, whether it can be exported, and what it may do.
type Import = { name: unknown; hash: unknown; extractable: unknown; usages: unknown }
async function importsDuring(run: () => Promise<unknown>) {
  const subtle = crypto.subtle
  const original = subtle.importKey
  const imports: Import[] = []
  subtle.importKey = function (this: SubtleCrypto, ...args: Parameters<SubtleCrypto['importKey']>) {
    const algorithm = args[2] as { name?: unknown; hash?: unknown }
    const hash = typeof algorithm.hash === 'object' && algorithm.hash !== null ? (algorithm.hash as { name?: unknown }).name : algorithm.hash
    imports.push({ name: algorithm.name, hash, extractable: args[3], usages: [...(args[4] as string[])] })
    return original.apply(this, args)
  } as SubtleCrypto['importKey']
  try {
    await run()
  } finally {
    delete (subtle as { importKey?: unknown }).importKey
    if (subtle.importKey !== original) subtle.importKey = original
  }
  return imports
}

const KEY_LAW = 'key'
const VERIFY_KEY: Import = { name: 'HMAC', hash: 'SHA-256', extractable: false, usages: ['verify'] }
oracleProperty({
  id: 'github/key',
  owns: ['worker/github.ts#verifySignature'],
  law: {
    statement:
      'For every secret, body and header, every key verifySignature imports is an HMAC-SHA256 key that is not extractable and whose only use is verify.',
    authority: DECISION,
    limits: 'Observed through crypto.subtle.importKey; a key made another way is not seen.',
  },
  histories: {
    arbitrary: signatureArbitrary,
    runs: 50,
    fixedSeeds: [20261212],
    states: ['imported'],
    measured: ['none-imported'],
    constructed: [
      { name: 'right', enters: ['imported'], build: (): SignatureHistory => ({ secret: 's3cret', body: '{"action":"opened"}', form: 'right' }) },
    ],
  },
  model: () => ({ allowed: VERIFY_KEY }),
  reached: (_history, trace) => {
    const imports = observed(trace, 'imports')
    return [Array.isArray(imports) && imports.length > 0 ? 'imported' : 'none-imported']
  },
  driver: async (history, observe) => {
    const bytes = new TextEncoder().encode(history.body)
    const header = await headerFor(history, await digest(history.secret, bytes))
    try {
      observe('imports', await importsDuring(() => verifySignature(history.secret, bytes, header)))
    } catch (error) {
      observe('imports', { threw: String(error) })
    }
  },
  check: (_history, observations, expected): Verdict => {
    const imports = observed(observations, 'imports')
    if (!Array.isArray(imports)) return differs('imports', KEY_LAW, imports, []) ?? pass
    for (const one of imports) {
      const wrong = differs('imports', KEY_LAW, one, expected.allowed)
      if (wrong) return wrong
    }
    return pass
  },
  calibrations: [
    {
      name: 'an extractable key',
      law: KEY_LAW,
      history: { constructed: 'right' },
      corrupt: (trace) => withValue(trace, 'imports', [{ ...VERIFY_KEY, extractable: true }]),
    },
    {
      name: 'a key that can sign',
      law: KEY_LAW,
      history: { constructed: 'right' },
      corrupt: (trace) => withValue(trace, 'imports', [{ ...VERIFY_KEY, usages: ['sign', 'verify'] }]),
    },
  ],
})

// The body laws: ignored actions and fields. One payload shape, each field drawn from right and wrong values;
// undefined leaves the field out.

const READ_ACTIONS = ['opened', 'edited', 'reopened', 'closed', 'ready_for_review', 'converted_to_draft', 'review_requested', 'synchronize']
const ERR = 'Not a pull request event Tack can read'
type Json = string | number | boolean | null | undefined | Json[] | { [key: string]: Json }
type BodyHistory = {
  shape: 'object' | 'array' | 'null' | 'string'
  action: Json
  protoAction: boolean
  pullRequest: 'object' | 'missing' | 'array' | 'string'
  number: Json
  title: Json
  body: Json
  url: Json
  state: Json
  merged: Json
  draft: Json
  user: 'object' | 'missing' | 'string'
  login: Json
  authorId: Json
  head: 'object' | 'missing' | 'null'
  ref: Json
  sha: Json
  repository: 'object' | 'missing' | 'null'
  repo: Json
  repoId: Json
}
const text = fc.string({ unit: 'binary', maxLength: 12 })
// A commit: 40 lowercase hex digits (SHA-1), or 64 in a SHA-256 repository.
const hexDigit = fc.constantFrom(...'0123456789abcdef')
const sha = fc.oneof(fc.string({ unit: hexDigit, minLength: 40, maxLength: 40 }), fc.string({ unit: hexDigit, minLength: 64, maxLength: 64 }))
const SHA = 'a'.repeat(40)
const wrongShas: Json[] = [
  'A'.repeat(40),
  'a'.repeat(39),
  'a'.repeat(41),
  'a'.repeat(63),
  'a'.repeat(65),
  'g'.repeat(40),
  ` ${'a'.repeat(39)}`,
  '',
  40,
  null,
  undefined,
]
const id = fc.integer({ min: 1, max: 2 ** 31 })
const wrongIds: Json[] = [0, -1, 1.5, '7', null, undefined, true]
const field = <T extends Json>(right: fc.Arbitrary<T>, wrong: Json[]) =>
  fc.oneof({ arbitrary: right as fc.Arbitrary<Json>, weight: 12 }, { arbitrary: fc.constantFrom<Json>(...wrong), weight: 1 })
const bodyArbitrary: fc.Arbitrary<BodyHistory> = fc.record({
  shape: fc.oneof(
    { arbitrary: fc.constant('object' as const), weight: 30 },
    { arbitrary: fc.constantFrom('array' as const, 'null' as const, 'string' as const), weight: 1 },
  ),
  action: fc.oneof(
    { arbitrary: fc.constantFrom<Json>(...READ_ACTIONS), weight: 10 },
    {
      arbitrary: fc.constantFrom<Json>(
        'labeled',
        'assigned',
        'auto_merge_enabled',
        'review_request_removed',
        'Opened',
        'Synchronize',
        'merged',
        'toString',
        '__proto__',
        '',
      ),
      weight: 3,
    },
    { arbitrary: fc.constantFrom<Json>(undefined, null, 42, ['opened']), weight: 1 },
  ),
  protoAction: fc.boolean(),
  pullRequest: fc.oneof(
    { arbitrary: fc.constant('object' as const), weight: 30 },
    { arbitrary: fc.constantFrom('missing' as const, 'array' as const, 'string' as const), weight: 1 },
  ),
  number: field(fc.integer({ min: 1, max: 100000 }), [0, -3, 1.5, '42', null, undefined, 2 ** 53, 1e21]),
  title: field(text, [null, 5, undefined, ['x']]),
  body: field(fc.option(text, { nil: null }), [undefined, 5, false]),
  url: field(fc.constantFrom('https://github.com/Reuzehagel/Tack/pull/7', 'https://x'), [
    'http://github.com/pull/7',
    'javascript:alert(1)',
    ' https://x',
    'HTTPS://x',
    'https:/x',
    '',
    5,
    undefined,
  ]),
  state: field(fc.constantFrom('open', 'closed'), ['merged', 'Open', '', null, undefined, 1]),
  merged: fc.constantFrom<Json>(true, false, null, undefined, 'true', 1),
  draft: field(fc.boolean(), ['false', 0, null, undefined]),
  user: fc.oneof(
    { arbitrary: fc.constant('object' as const), weight: 30 },
    { arbitrary: fc.constantFrom('missing' as const, 'string' as const), weight: 1 },
  ),
  login: field(fc.constantFrom('octocat', 'Reuzehagel', 'a'), ['', 5, null, undefined]),
  authorId: field(id, wrongIds),
  head: fc.oneof(
    { arbitrary: fc.constant('object' as const), weight: 30 },
    { arbitrary: fc.constantFrom('missing' as const, 'null' as const), weight: 1 },
  ),
  ref: field(text, [5, null, undefined]),
  sha: field(sha, wrongShas),
  repository: fc.oneof(
    { arbitrary: fc.constant('object' as const), weight: 30 },
    { arbitrary: fc.constantFrom('missing' as const, 'null' as const), weight: 1 },
  ),
  repo: field(fc.constantFrom('Reuzehagel/Tack', 'a/b'), ['', 5, null, undefined]),
  repoId: field(id, wrongIds),
})

// The delivery as JSON text, the way GitHub sends it.
function bodyText(h: BodyHistory): string {
  if (h.shape === 'null') return 'null'
  if (h.shape === 'string') return JSON.stringify('opened')
  if (h.shape === 'array') return JSON.stringify([{ action: h.action }])
  const pr: Record<string, Json> = {
    number: h.number,
    title: h.title,
    body: h.body,
    html_url: h.url,
    state: h.state,
    merged: h.merged,
    draft: h.draft,
  }
  if (h.user !== 'missing') pr.user = h.user === 'string' ? 'octocat' : { login: h.login, id: h.authorId }
  if (h.head !== 'missing') pr.head = h.head === 'null' ? null : { ref: h.ref, sha: h.sha }
  const event: Record<string, Json> = { action: h.action }
  if (h.pullRequest !== 'missing') event.pull_request = h.pullRequest === 'object' ? pr : h.pullRequest === 'array' ? [pr] : 'pr'
  if (h.repository !== 'missing') event.repository = h.repository === 'null' ? null : { full_name: h.repo, id: h.repoId }
  const json = JSON.stringify(event)
  // An action only under an own "__proto__" key, which JSON.parse keeps as a plain property.
  if (!h.protoAction || h.action !== undefined) return json
  return json === '{}' ? '{"__proto__":{"action":"opened"}}' : `{"__proto__":{"action":"opened"},${json.slice(1)}`
}

type BodyOutcome = { ok: true; value: null | Record<string, Json> } | { ok: false; error: string }
const isText = (value: Json): value is string => typeof value === 'string'
const isId = (value: Json) => typeof value === 'number' && Number.isInteger(value) && value >= 1
const isSha = (value: Json) =>
  isText(value) && (value.length === 40 || value.length === 64) && [...value].every((c) => '0123456789abcdef'.includes(c))
// The rule each field must meet, from the law: the shape GitHub's payload has.
function bodyModel(h: BodyHistory): { outcome: BodyOutcome; states: string[] } {
  const refused = (state: string) => ({ outcome: { ok: false as const, error: ERR }, states: [state] })
  if (h.shape !== 'object') return refused('not-an-object')
  if (!isText(h.action)) return refused('no-action')
  if (!READ_ACTIONS.includes(h.action)) return { outcome: { ok: true, value: null }, states: ['ignored'] }
  const fieldsRight =
    h.pullRequest === 'object' &&
    typeof h.number === 'number' &&
    Number.isInteger(h.number) &&
    h.number >= 1 &&
    isText(h.title) &&
    (isText(h.body) || h.body === null) &&
    isText(h.url) &&
    h.url.startsWith('https://') &&
    (h.state === 'open' || h.state === 'closed') &&
    h.user === 'object' &&
    isText(h.login) &&
    h.login !== '' &&
    h.head === 'object' &&
    isText(h.ref) &&
    h.repository === 'object' &&
    isText(h.repo) &&
    h.repo !== '' &&
    isId(h.repoId) &&
    isId(h.authorId) &&
    typeof h.draft === 'boolean' &&
    isSha(h.sha)
  if (!fieldsRight) return refused('refused-field')
  const state = h.merged === true ? 'merged' : (h.state as string)
  return {
    outcome: {
      ok: true,
      value: {
        action: h.action,
        repo: h.repo as string,
        number: h.number as number,
        title: h.title as string,
        url: h.url as string,
        state,
        draft: h.draft as boolean,
        headSha: h.sha as string,
        author: h.login as string,
        authorId: h.authorId as number,
        repoId: h.repoId as number,
      },
    },
    states: [`accepted-${state}`, ...(h.draft === true ? ['draft'] : [])],
  }
}

const right: BodyHistory = {
  shape: 'object',
  action: 'opened',
  protoAction: false,
  pullRequest: 'object',
  number: 7,
  title: 'Fix login',
  body: null,
  url: 'https://github.com/Reuzehagel/Tack/pull/7',
  state: 'open',
  merged: false,
  draft: false,
  user: 'object',
  login: 'octocat',
  authorId: 583231,
  head: 'object',
  ref: 'main',
  sha: SHA,
  repository: 'object',
  repo: 'Reuzehagel/Tack',
  repoId: 7701,
}
const bodyDriver = (h: BodyHistory, observe: (checkpoint: string, value: unknown) => void) => {
  try {
    const result = parsePullRequestEvent(JSON.parse(bodyText(h)), ['TCK'])
    // Keys are the keys and moves laws'; the body laws compare the rest.
    observe('result', result.ok && result.value ? { ok: true, value: { ...result.value, keys: undefined, moves: undefined } } : result)
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}
const withoutKeys = (value: unknown) => JSON.parse(JSON.stringify(value ?? null)) as unknown

const IGNORED_LAW = 'ignored actions'
oracleProperty({
  id: 'github/ignored-actions',
  owns: ['worker/github.ts#parsePullRequestEvent'],
  law: {
    statement:
      'For every object body whose action is a string other than opened, edited, reopened, closed, ready_for_review, converted_to_draft, review_requested and synchronize, parsePullRequestEvent answers ignored (ok, null), whatever the rest of the body holds.',
    authority: `GitHub docs, pull_request webhook ("action" names the activity); ${DECISION}; ${APP_DECISION}`,
    limits: 'Bodies are bounded mutations of one payload shape.',
  },
  histories: {
    arbitrary: bodyArbitrary,
    runs: 200,
    fixedSeeds: [20261212],
    states: ['ignored'],
    measured: ['accepted-open', 'accepted-closed', 'accepted-merged', 'draft', 'refused-field', 'no-action', 'not-an-object'],
    constructed: [
      { name: 'labeled', enters: ['ignored'], build: (): BodyHistory => ({ ...right, action: 'labeled' }) },
      { name: 'a read action in another case', enters: ['ignored'], build: (): BodyHistory => ({ ...right, action: 'Synchronize' }) },
      { name: 'a prototype name', enters: ['ignored'], build: (): BodyHistory => ({ ...right, action: 'toString' }) },
      {
        name: 'ignored with broken fields',
        enters: ['ignored'],
        build: (): BodyHistory => ({ ...right, action: 'labeled', number: '42', pullRequest: 'missing', repository: 'null' }),
      },
    ],
  },
  model: (h) => bodyModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: bodyDriver,
  check: (_h, observations, expected): Verdict =>
    expected.states.includes('ignored')
      ? (differs('result', IGNORED_LAW, withoutKeys(observed(observations, 'result')), expected.outcome) ?? pass)
      : pass,
  calibrations: [
    {
      name: 'ignored as refused',
      law: IGNORED_LAW,
      history: { constructed: 'ignored with broken fields' },
      corrupt: (trace) => withValue(trace, 'result', { ok: false, error: ERR }),
    },
  ],
})

const FIELDS_LAW = 'fields'
oracleProperty({
  id: 'github/fields',
  owns: ['worker/github.ts#parsePullRequestEvent'],
  law: {
    statement:
      'For every body that is not an ignored action, parsePullRequestEvent accepts exactly when pull_request.number, pull_request.user.id and repository.id are positive integers, title a string, body a string or null, html_url a string starting "https://", state "open" or "closed", draft true or false, user.login and repository.full_name non-empty strings, head.ref a string and head.sha 40 or 64 lowercase hex digits, and returns action, repo, repoId, number, title, url, state, draft, headSha, author and authorId as given, with state "merged" when pull_request.merged is exactly true; it refuses the rest, a non-object body or a missing or non-string action included, with one message, and never throws.',
    authority: `GitHub docs, pull_request webhook payload (pull_request.number, title, body, html_url, state, merged, draft, user.login, user.id, head.ref, head.sha, repository.full_name, repository.id); ${DECISION}; ${APP_DECISION}`,
    limits: 'Bodies are bounded mutations of one payload shape. Duplicate JSON keys are not generated.',
  },
  histories: {
    arbitrary: bodyArbitrary,
    runs: 200,
    fixedSeeds: [20261212],
    states: ['accepted-open', 'accepted-closed', 'accepted-merged', 'draft', 'refused-field', 'no-action', 'not-an-object'],
    measured: ['ignored'],
    constructed: [
      { name: 'opened', enters: ['accepted-open'], build: (): BodyHistory => right },
      {
        name: 'converted to a draft',
        enters: ['accepted-open', 'draft'],
        build: (): BodyHistory => ({ ...right, action: 'converted_to_draft', draft: true, sha: 'f'.repeat(64) }),
      },
      { name: 'ready for review', enters: ['accepted-open'], build: (): BodyHistory => ({ ...right, action: 'ready_for_review' }) },
      { name: 'review requested', enters: ['accepted-open'], build: (): BodyHistory => ({ ...right, action: 'review_requested' }) },
      {
        name: 'synchronize',
        enters: ['accepted-open'],
        build: (): BodyHistory => ({ ...right, action: 'synchronize', sha: '0123456789abcdef'.repeat(4) }),
      },
      { name: 'an uppercase sha', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, sha: 'A'.repeat(40) }) },
      { name: 'a 41-digit sha', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, sha: 'a'.repeat(41) }) },
      { name: 'no draft field', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, draft: undefined }) },
      { name: 'an author id as text', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, authorId: '7' }) },
      { name: 'a repository id of 0', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, repoId: 0 }) },
      { name: 'no repository', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, repository: 'missing' }) },
      { name: 'no pull request', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, pullRequest: 'missing' }) },
      {
        name: 'closed unmerged',
        enters: ['accepted-closed'],
        build: (): BodyHistory => ({ ...right, action: 'closed', state: 'closed', merged: false, body: 'text' }),
      },
      { name: 'merged', enters: ['accepted-merged'], build: (): BodyHistory => ({ ...right, action: 'closed', state: 'closed', merged: true }) },
      {
        name: 'merged says true as text',
        enters: ['accepted-closed'],
        build: (): BodyHistory => ({ ...right, action: 'closed', state: 'closed', merged: 'true' }),
      },
      { name: 'an http url', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, url: 'http://github.com/pull/7' }) },
      { name: 'a number as text', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, number: '42' }) },
      { name: 'no body field', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, body: undefined }) },
      { name: 'an empty login', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, login: '' }) },
      { name: 'no head', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, head: 'null' }) },
      { name: 'state merged', enters: ['refused-field'], build: (): BodyHistory => ({ ...right, state: 'merged' }) },
      { name: 'an action only in __proto__', enters: ['no-action'], build: (): BodyHistory => ({ ...right, action: undefined, protoAction: true }) },
      { name: 'an array', enters: ['not-an-object'], build: (): BodyHistory => ({ ...right, shape: 'array' }) },
      { name: 'null', enters: ['not-an-object'], build: (): BodyHistory => ({ ...right, shape: 'null' }) },
    ],
  },
  model: (h) => bodyModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: bodyDriver,
  check: (_h, observations, expected): Verdict =>
    expected.states.includes('ignored')
      ? pass
      : (differs('result', FIELDS_LAW, withoutKeys(observed(observations, 'result')), expected.outcome) ?? pass),
  calibrations: [
    {
      name: 'an uppercase sha accepted',
      law: FIELDS_LAW,
      history: { constructed: 'an uppercase sha' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'opened',
            repo: 'Reuzehagel/Tack',
            number: 7,
            title: 'Fix login',
            url: 'https://github.com/Reuzehagel/Tack/pull/7',
            state: 'open',
            draft: false,
            headSha: 'A'.repeat(40),
            author: 'octocat',
            authorId: 583231,
            repoId: 7701,
          },
        }),
    },
    {
      name: 'merged read from state',
      law: FIELDS_LAW,
      history: { constructed: 'merged' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'closed',
            repo: 'Reuzehagel/Tack',
            number: 7,
            title: 'Fix login',
            url: 'https://github.com/Reuzehagel/Tack/pull/7',
            state: 'closed',
            draft: false,
            headSha: SHA,
            author: 'octocat',
            authorId: 583231,
            repoId: 7701,
          },
        }),
    },
    {
      name: 'http accepted',
      law: FIELDS_LAW,
      history: { constructed: 'an http url' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'opened',
            repo: 'Reuzehagel/Tack',
            number: 7,
            title: 'Fix login',
            url: 'http://github.com/pull/7',
            state: 'open',
            draft: false,
            headSha: SHA,
            author: 'octocat',
            authorId: 583231,
            repoId: 7701,
          },
        }),
    },
  ],
})

// The keys law: texts built from key-like tokens and the characters around them.

const PROJECTS = ['TCK', 'WEB', 'OP1', 'AB', 'ABCDE']
type KeyToken =
  | { kind: 'key'; project: string; letterCase: 'upper' | 'lower' | 'mixed'; sep: string; number: string }
  | { kind: 'text'; text: string }
const tokenArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('key' as const),
      project: fc.constantFrom('TCK', 'WEB', 'OP1', 'AB', 'ABCDE', 'TC', 'XYZ'),
      letterCase: fc.constantFrom('upper' as const, 'lower' as const, 'mixed' as const),
      sep: fc.oneof({ arbitrary: fc.constant('-'), weight: 6 }, { arbitrary: fc.constantFrom(' ', '_', '#', '--', '‐'), weight: 1 }),
      number: fc.constantFrom('12', '1', '123', '7', '012', '0', '99999999999999999999'),
    }),
    weight: 3,
  },
  // Around a key: separators, letters and digits that touch it (é, an Arabic-Indic three, an astral letter, the
  // Kelvin sign and the long s, which case-insensitive matching reads as k and s).
  {
    arbitrary: fc.record({
      kind: fc.constant('text' as const),
      text: fc.constantFrom(' ', '-', '_', '/', '.', '\n', 'a', 'X', '9', 'é', '٣', '𝐀', 'K', 'ſ', 'TCK', 'fix ', 'login'),
    }),
    weight: 4,
  },
) as fc.Arbitrary<KeyToken>
type KeysHistory = { projects: string[]; title: KeyToken[]; body: KeyToken[] | null; branch: KeyToken[] }
const tokens = fc.array(tokenArbitrary, { maxLength: 6 })
const keysArbitrary: fc.Arbitrary<KeysHistory> = fc.record({
  projects: fc.subarray(PROJECTS, { minLength: 0 }),
  title: tokens,
  body: fc.option(tokens, { nil: null }),
  branch: tokens,
})
const render = (token: KeyToken) => {
  if (token.kind === 'text') return token.text
  const project =
    token.letterCase === 'upper'
      ? token.project
      : token.letterCase === 'lower'
        ? token.project.toLowerCase()
        : [...token.project].map((c, i) => (i % 2 ? c.toLowerCase() : c)).join('')
  return `${project}${token.sep}${token.number}`
}
type KeysPlan = { projects: string[]; title: string; body: string | null; branch: string }
const resolveKeys = (h: KeysHistory): KeysPlan => ({
  projects: h.projects,
  title: h.title.map(render).join(''),
  body: h.body && h.body.map(render).join(''),
  branch: h.branch.map(render).join(''),
})

function keysModel(plan: KeysPlan) {
  const parts = {
    title: keysIn(plan.title, plan.projects),
    body: keysIn(plan.body ?? '', plan.projects),
    branch: keysIn(plan.branch, plan.projects, true),
  }
  const all = [...parts.title.found, ...parts.body.found, ...parts.branch.found]
  const states = [
    ...(['title', 'body', 'branch'] as const).filter((part) => parts[part].found.length > 0),
    ...(all.length > new Set(all).size ? ['repeated'] : []),
    ...(all.length === 0 ? ['none'] : []),
    ...(Object.values(parts).some((part) => part.nearMisses.length > 0) ? ['near-miss'] : []),
    ...(parts.title.paths.length + parts.body.paths.length > 0 ? ['path'] : []),
    // A branch key after / in lowercase, which a title or body would leave out.
    ...(keysIn(plan.branch, plan.projects).paths.length > 0 ? ['branch-folder'] : []),
  ]
  return { keys: [...new Set(all)].sort(), states }
}

const key = (project: string, number: string, letterCase: 'upper' | 'lower' | 'mixed' = 'upper'): KeyToken => ({
  kind: 'key',
  project,
  letterCase,
  sep: '-',
  number,
})
const word = (text: string): KeyToken => ({ kind: 'text', text })

const KEYS_LAW = 'keys'
oracleProperty({
  id: 'github/keys',
  owns: ['worker/github.ts#parsePullRequestEvent'],
  law: {
    statement:
      'For every title, body, branch name and list of project keys, keys is the set of issue keys written in them: a listed project key in any case, a hyphen and a number with no leading zero, with no letter or digit right before or after, but in the title or body not right after / unless the project key is in capitals, in capitals, each once, in any order.',
    authority: `${DECISION}; ${PATHS_DECISION}; docs/data/projects.md (a key is its project's key and its number in that project)`,
    limits: 'Texts are up to six tokens from a fixed set of keys and the characters around them.',
  },
  histories: {
    arbitrary: keysArbitrary,
    runs: 200,
    fixedSeeds: [20261212],
    states: ['title', 'body', 'branch', 'repeated', 'none', 'near-miss', 'path', 'branch-folder'],
    constructed: [
      {
        name: 'paths',
        enters: ['body', 'branch', 'path', 'branch-folder'],
        build: (): KeysHistory => ({
          projects: ['TCK', 'OP1'],
          title: [word('/'), key('TCK', '1', 'lower'), word(' '), word('/'), key('OP1', '7', 'mixed')],
          body: [key('TCK', '123'), word('/'), key('TCK', '99999999999999999999'), word('/'), key('TCK', '12', 'mixed')],
          branch: [word('a'), word('/'), key('TCK', '7', 'lower'), word('-'), word('login')],
        }),
      },
      {
        name: 'a lowercase key in the title',
        enters: ['title'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [word('fix '), key('TCK', '12', 'lower')], body: null, branch: [] }),
      },
      {
        name: 'a branch name',
        enters: ['branch'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [],
          body: null,
          branch: [key('TCK', '12', 'lower'), word('-'), word('fix '), word('login')],
        }),
      },
      {
        name: 'the same key twice',
        enters: ['title', 'body', 'repeated'],
        build: (): KeysHistory => ({
          projects: ['TCK', 'WEB'],
          title: [key('TCK', '7')],
          body: [key('TCK', '7', 'mixed'), word('/'), key('WEB', '1')],
          branch: [],
        }),
      },
      {
        name: 'a longer number',
        enters: ['branch'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [], body: null, branch: [key('TCK', '123', 'lower'), word('-'), word('login')] }),
      },
      {
        name: 'letters touching',
        enters: ['near-miss', 'none'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [word('X'), key('TCK', '12')],
          body: [key('TCK', '12'), word('a')],
          branch: [key('TCK', '012')],
        }),
      },
      {
        name: 'the Kelvin sign',
        enters: ['near-miss', 'none'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [key('TC', '12')],
          body: [word(' '), word('X'), word('K')],
          branch: [word('TCK'), word('-'), word('9')],
        }),
      },
      {
        name: 'no such project',
        enters: ['none'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [key('XYZ', '1')], body: null, branch: [key('AB', '1')] }),
      },
    ],
  },
  resolve: resolveKeys,
  model: (plan) => keysModel(plan),
  reached: (_plan, _trace, expected) => expected.states,
  driver: (plan, observe) => {
    const event = {
      action: 'opened',
      pull_request: {
        number: 1,
        title: plan.title,
        body: plan.body,
        html_url: 'https://github.com/a/b/pull/1',
        state: 'open',
        merged: false,
        draft: false,
        user: { login: 'a', id: 1 },
        head: { ref: plan.branch, sha: SHA },
      },
      repository: { full_name: 'a/b', id: 1 },
    }
    try {
      const result = parsePullRequestEvent(event, plan.projects)
      observe('keys', result.ok && result.value ? result.value.keys : result)
    } catch (error) {
      observe('keys', { threw: String(error) })
    }
  },
  // Any order: both sides compare sorted, so a repeated key still differs.
  check: (_plan, observations, expected): Verdict => {
    const keys = observed(observations, 'keys')
    return differs('keys', KEYS_LAW, Array.isArray(keys) ? [...(keys as string[])].sort() : keys, expected.keys) ?? pass
  },
  calibrations: [
    {
      name: 'TCK-12 found in TCK-123',
      law: KEYS_LAW,
      history: { constructed: 'a longer number' },
      corrupt: (trace) => withValue(trace, 'keys', ['TCK-12']),
    },
    {
      name: 'a repeat kept',
      law: KEYS_LAW,
      history: { constructed: 'the same key twice' },
      corrupt: (trace) => withValue(trace, 'keys', ['TCK-7', 'TCK-7', 'WEB-1']),
    },
    {
      name: 'lowercase kept',
      law: KEYS_LAW,
      history: { constructed: 'a lowercase key in the title' },
      corrupt: (trace) => withValue(trace, 'keys', ['tck-12']),
    },
    {
      name: 'a path kept',
      law: KEYS_LAW,
      history: { constructed: 'paths' },
      corrupt: (trace) => withValue(trace, 'keys', ['TCK-1', 'TCK-123', 'TCK-7', 'TCK-99999999999999999999']),
    },
    {
      name: 'a branch folder dropped',
      law: KEYS_LAW,
      history: { constructed: 'paths' },
      corrupt: (trace) => withValue(trace, 'keys', ['TCK-123', 'TCK-99999999999999999999']),
    },
  ],
})

// The moves law: the keys texts above, with closing words, joins and their near misses in the body (the long s, which
// case-insensitive matching reads as s; a word that only ends in one; a colon with no space; a line break).

const movesTextArbitrary = fc.record({
  kind: fc.constant('text' as const),
  text: fc.constantFrom(
    'Fixes ',
    'fixes',
    'Closes: ',
    'CLOSED ',
    'resolve ',
    'Completed\t',
    'fix:',
    ' ',
    'Prefixes ',
    'cloſes ',
    'closing ',
    'see ',
    ', ',
    ',',
    ' and ',
    'AND ',
    ', and ',
    ':',
    '\t',
    '\n',
  ),
})
const bodyTokens = fc.array(
  fc.oneof({ arbitrary: tokenArbitrary, weight: 5 }, { arbitrary: movesTextArbitrary as fc.Arbitrary<KeyToken>, weight: 4 }),
  {
    maxLength: 8,
  },
)
const movesArbitrary: fc.Arbitrary<KeysHistory> = fc.record({
  projects: fc.subarray(PROJECTS, { minLength: 0 }),
  title: tokens,
  body: fc.option(bodyTokens, { nil: null }),
  branch: tokens,
})

function movesModel(plan: KeysPlan) {
  const named = [...keysIn(plan.title, plan.projects).found, ...keysIn(plan.branch, plan.projects, true).found]
  const body = movesIn(plan.body ?? '', plan.projects)
  const moves = new Set([...named, ...body.moves])
  const mentioned = keysIn(plan.body ?? '', plan.projects).found.filter((key) => !moves.has(key))
  const states = [
    ...(named.length > 0 ? ['title-or-branch'] : []),
    ...(body.moves.length > 0 ? ['closing'] : []),
    ...(body.joined ? ['joined'] : []),
    ...(mentioned.length > 0 ? ['mention'] : []),
    ...(body.nearMiss ? ['near-miss'] : []),
  ]
  return { moves: [...moves].sort(), states }
}

const MOVES_LAW = 'moves'
oracleProperty({
  id: 'github/moves',
  owns: ['worker/github.ts#parsePullRequestEvent'],
  law: {
    statement:
      'For every title, body, branch name and list of project keys, moves is the set of the keys (as the keys law reads them) written in the title or the branch name, or in the body after a closing word (close, closes, closed, fix, fixes, fixed, resolve, resolves, resolved, complete, completes or completed, in any ASCII case, no letter or digit touching either end), an optional colon and one or more spaces or tabs, or joined to a moving key by a comma, the word "and" (any ASCII case) or both with only spaces or tabs around them, in any order; every other key is only mentioned.',
    authority: `${MOVES_DECISION}; Linear's closing words ("magic words"), which the TCK-26 proposal follows`,
    limits:
      'Texts are up to six tokens in the title and branch and eight in the body, from a fixed set of keys, closing words, joins and the characters around them. A negation is not read: "doesn\'t fix TCK-7" moves TCK-7.',
  },
  histories: {
    arbitrary: movesArbitrary,
    runs: 200,
    fixedSeeds: [20261215],
    states: ['title-or-branch', 'closing', 'joined', 'mention', 'near-miss'],
    constructed: [
      {
        name: 'a follow-up mention',
        enters: ['title-or-branch', 'mention'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [word('fix '), key('TCK', '7')], body: [word('see '), key('TCK', '12')], branch: [] }),
      },
      {
        name: 'a branch name',
        enters: ['title-or-branch'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [], body: null, branch: [key('TCK', '7', 'lower'), word('-'), word('login')] }),
      },
      {
        name: 'a list',
        enters: ['closing', 'joined'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [],
          body: [word('Closes: '), key('TCK', '1'), word(', '), key('TCK', '12', 'mixed'), word(' and '), key('TCK', '123')],
          branch: [],
        }),
      },
      {
        name: 'a list that ends',
        enters: ['closing', 'mention'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [],
          body: [word('Fixes '), key('TCK', '7'), word(', '), word('see '), key('TCK', '12'), word(' and '), key('TCK', '1')],
          branch: [],
        }),
      },
      {
        name: 'near misses',
        enters: ['near-miss', 'mention'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [],
          body: [word('Prefixes '), key('TCK', '1'), word('\n'), word('cloſes '), key('TCK', '7'), word('\n'), word('fix:'), key('TCK', '12')],
          branch: [],
        }),
      },
      {
        name: 'a line break',
        enters: ['mention'],
        build: (): KeysHistory => ({ projects: ['TCK'], title: [], body: [word('fixes'), word('\n'), key('TCK', '7')], branch: [] }),
      },
      {
        name: 'a list through another project',
        enters: ['closing', 'joined', 'mention'],
        build: (): KeysHistory => ({
          projects: ['TCK'],
          title: [],
          body: [word('CLOSED '), key('TCK', '1'), word(', and '), key('TCK', '7'), word(', '), key('XYZ', '1'), word(', '), key('TCK', '12')],
          branch: [],
        }),
      },
    ],
  },
  resolve: resolveKeys,
  model: (plan) => movesModel(plan),
  reached: (_plan, _trace, expected) => expected.states,
  driver: (plan, observe) => {
    const event = {
      action: 'opened',
      pull_request: {
        number: 1,
        title: plan.title,
        body: plan.body,
        html_url: 'https://github.com/a/b/pull/1',
        state: 'open',
        merged: false,
        draft: false,
        user: { login: 'a', id: 1 },
        head: { ref: plan.branch, sha: SHA },
      },
      repository: { full_name: 'a/b', id: 1 },
    }
    try {
      const result = parsePullRequestEvent(event, plan.projects)
      observe('moves', result.ok && result.value ? result.value.moves : result)
    } catch (error) {
      observe('moves', { threw: String(error) })
    }
  },
  // Any order: both sides compare sorted, so a repeated key still differs.
  check: (_plan, observations, expected): Verdict => {
    const moves = observed(observations, 'moves')
    return differs('moves', MOVES_LAW, Array.isArray(moves) ? [...(moves as string[])].sort() : moves, expected.moves) ?? pass
  },
  calibrations: [
    {
      name: 'a follow-up moves',
      law: MOVES_LAW,
      history: { constructed: 'a follow-up mention' },
      corrupt: (trace) => withValue(trace, 'moves', ['TCK-12', 'TCK-7']),
    },
    {
      name: 'one closing word per key',
      law: MOVES_LAW,
      history: { constructed: 'a list' },
      corrupt: (trace) => withValue(trace, 'moves', ['TCK-1']),
    },
    {
      name: 'the long s read as s',
      law: MOVES_LAW,
      history: { constructed: 'near misses' },
      corrupt: (trace) => withValue(trace, 'moves', ['TCK-7']),
    },
  ],
})
