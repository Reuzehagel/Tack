/*
This oracle owns what `POST /api/uploads` makes of a file's bytes: the image
type it is stored as, or the refusal, checked on what `checkUpload(bytes)`
returns. It owns `worker/uploads.ts#checkUpload` and the `ascii` it reads headers with.

```ts
checkUpload(bytesOf('\x89PNG\r\n\x1a\n…')) // → { ok: true, type: 'image/png' }, whatever follows the signature
checkUpload(bytesOf('GIF88a…')) // → { ok: false, status: 415, error: 'Only PNG, JPEG, GIF and WebP images can be uploaded' }
checkUpload(bytesOf('<svg …')) // → refused 415: SVG is never an upload type
checkUpload(pngOf(10 * 1024 * 1024)) // → { ok: true, type: 'image/png' }: exactly 10 MB is allowed
checkUpload(anyOf(10 * 1024 * 1024 + 1)) // → { ok: false, status: 413, error: 'Images can be up to 10 MB' }, whatever its first bytes
```

What does a GIF89a header followed by an SVG document upload as? A GIF: the type
comes from the first bytes alone, and the file is served as that type with
`nosniff`, so no browser reads it as SVG. And what does 10 MB of text get? 413,
not 415: the size is answered before the type.

Two parts decide the answer. The signature: the first bytes of the file,
compared with PNG's eight-byte signature (89 50 4E 47 0D 0A 1A 0A), JPEG's start
of image followed by a marker (FF D8 FF), a GIF87a or GIF89a header, and a RIFF
container (RIFF, any four bytes of size, then WEBP). The limit: 10 × 1024 × 1024
bytes.

For every byte sequence of at most the limit, `checkUpload` accepts it with the
type whose signature it starts with, whatever follows, refuses every other with
415 "Only PNG, JPEG, GIF and WebP images can be uploaded", and never throws. For
every byte sequence over the limit, it refuses with 413 "Images can be up to 10
MB", whatever its first bytes; at or under the limit it never answers 413. The
sources are `docs/data/routes.md` ("tells the type from the first bytes, whatever the
request claims: PNG, JPEG, GIF or WebP, never SVG (it can carry scripts), up to
10 MB"), `worker/api-uploads.test.ts`, and decisions Nick (GitHub Reuzehagel) left to
the agent, 2026-12-12: a file counts as its type once it starts with the whole
signature, even if nothing follows; 10 MB is 10 × 1024 × 1024 bytes and a file
of exactly that size is allowed; a file over the limit is refused for its size
before its type is looked at.

The model reads the first twelve bytes as hex against patterns written from
the formats' own headers, and the length against its own limit, never
production's. Histories are a head (each signature, near misses one byte off,
SVG and other text, random bytes) followed by one fill byte up to a length that
is small, so a short length cuts a signature off, or within two bytes of the
limit. The driver builds the bytes and records the result or the error.

Limits. The file's later bytes are one repeated value; only the first twelve
can change the type. Lengths between 32 bytes and two below the limit are not
generated: the answer can change only at the signature's end and at the limit.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, type Observation, type Verdict } from '@tanstack/oracles'
import { checkUpload } from './uploads'

// From the formats' headers, not from production.
const LIMIT = 10 * 1024 * 1024
const FORMATS: [type: string, signature: RegExp][] = [
  ['image/png', /^89504e470d0a1a0a/],
  ['image/jpeg', /^ffd8ff/],
  ['image/gif', /^474946383[79]61/],
  ['image/webp', /^52494646[0-9a-f]{8}57454250/],
]
const NOT_AN_IMAGE = { ok: false, status: 415, error: 'Only PNG, JPEG, GIF and WebP images can be uploaded' }
const TOO_LARGE = { ok: false, status: 413, error: 'Images can be up to 10 MB' }

const hex = (text: string) => [...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('')
const HEADS = [
  '89504e470d0a1a0a', // PNG
  'ffd8ffe0', // JPEG (JFIF)
  hex('GIF87a'),
  hex('GIF89a'),
  `${hex('RIFF')}24000000${hex('WEBP')}`,
  // One byte off, or in the wrong place.
  '88504e470d0a1a0a',
  '89504e470d0a1a0b',
  'ffd8fe',
  'fed8ff',
  '20ffd8ff',
  hex('GIF88a'),
  hex('gif89a'),
  `${hex('RIFX')}24000000${hex('WEBP')}`,
  `${hex('RIFF')}24000000${hex('WEBX')}`,
  `${hex('RIFF')}24000000${hex('AVI ')}`,
  // SVG, with and without a byte order mark, and other text.
  hex('<svg xmlns="http://www.w3.org/2000/svg">'),
  `efbbbf${hex('<svg>')}`,
  hex('<!DOCTYPE html>'),
]

// A head, a byte that fills the rest, and a length: small (which may cut the head off) or near the limit.
type History = { head: string; fill: number; length: { near: 'start'; at: number } | { near: 'limit'; delta: number } }
const arbitrary: fc.Arbitrary<History> = fc.record({
  head: fc.oneof({ arbitrary: fc.constantFrom(...HEADS), weight: 4 }, { arbitrary: fc.stringMatching(/^(?:[0-9a-f]{2}){0,12}$/), weight: 1 }),
  fill: fc.integer({ min: 0, max: 255 }),
  length: fc.oneof(
    {
      arbitrary: fc.record({ near: fc.constant<'start'>('start'), at: fc.integer({ min: 0, max: 32 }) }, { requiredKeys: ['near', 'at'] }),
      weight: 5,
    },
    {
      arbitrary: fc.record({ near: fc.constant<'limit'>('limit'), delta: fc.integer({ min: -2, max: 2 }) }, { requiredKeys: ['near', 'delta'] }),
      weight: 1,
    },
  ),
})
type Plan = { head: string; fill: number; length: number }
const resolve = (history: History): Plan => ({
  head: history.head,
  fill: history.fill,
  length: history.length.near === 'start' ? history.length.at : LIMIT + history.length.delta,
})

// The file's first bytes, as hex: the head, then the fill, cut at the length.
const firstBytes = (plan: Plan) => (plan.head + plan.fill.toString(16).padStart(2, '0').repeat(12)).slice(0, Math.min(plan.length, 12) * 2)

function model(plan: Plan) {
  const type = FORMATS.find(([, signature]) => signature.test(firstBytes(plan)))?.[0]
  const accepted = type ? { ok: true, type } : NOT_AN_IMAGE
  const states = [
    plan.length > LIMIT ? (type ? 'over-limit-image' : 'over-limit-other') : type ? type : 'not-an-image',
    ...(plan.length === LIMIT && type ? ['at-limit-image'] : []),
    ...(plan.length < plan.head.length / 2 && FORMATS.some(([, signature]) => signature.test(plan.head)) ? ['cut-signature'] : []),
  ]
  return { result: plan.length > LIMIT ? TOO_LARGE : accepted, states }
}

function driver(plan: Plan, observe: (checkpoint: string, value: unknown) => void) {
  const bytes = new Uint8Array(plan.length).fill(plan.fill)
  for (let i = 0; i < plan.head.length / 2 && i < plan.length; i++) bytes[i] = Number.parseInt(plan.head.slice(i * 2, i * 2 + 2), 16)
  try {
    observe('result', checkUpload(bytes))
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}

const withValue = (trace: ReadonlyArray<Observation>, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === 'result' ? { ...observation, value } : observation))
const observed = (observations: ReadonlyArray<Observation>) => observations.find((observation) => observation.checkpoint === 'result')?.value
const small = (head: string, at = 24): History => ({ head, fill: 0x41, length: { near: 'start', at } })
const nearLimit = (head: string, delta: number): History => ({ head, fill: 0, length: { near: 'limit', delta } })

const TYPE_LAW = "an upload's type is its signature"
oracleProperty({
  id: 'uploads/type',
  owns: ['worker/uploads.ts#checkUpload', 'worker/uploads.ts#ascii'],
  law: {
    statement:
      'For every byte sequence of at most 10 × 1024 × 1024 bytes, checkUpload accepts it with the type whose signature it starts with (PNG, JPEG FF D8 FF, GIF87a or GIF89a, RIFF then four bytes then WEBP), whatever follows, refuses every other with 415 "Only PNG, JPEG, GIF and WebP images can be uploaded", and never throws.',
    authority:
      "docs/data/routes.md ('tells the type from the first bytes, whatever the request claims: PNG, JPEG, GIF or WebP, never SVG'); worker/api-uploads.test.ts 'POST /api/uploads takes PNG, JPEG, GIF and WebP only'; decisions Nick (GitHub Reuzehagel) left to the agent, 2026-12-12: a file counts as its type once it starts with the whole signature, even if nothing follows",
    limits: 'Bytes after the first twelve are one repeated value. Lengths between 32 bytes and two below the limit are not generated.',
  },
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [20261212],
    states: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'not-an-image', 'at-limit-image', 'cut-signature'],
    constructed: [
      { name: 'a PNG', enters: ['image/png'], build: (): History => small(HEADS[0]!) },
      { name: 'a JPEG signature and nothing after', enters: ['image/jpeg'], build: (): History => small('ffd8ff', 3) },
      { name: 'a GIF87a', enters: ['image/gif'], build: (): History => small(hex('GIF87a')) },
      { name: 'a GIF89a with an SVG after it', enters: ['image/gif'], build: (): History => small(hex('GIF89a<svg>'), 11) },
      { name: 'a WebP', enters: ['image/webp'], build: (): History => small(HEADS[4]!) },
      { name: 'GIF88a', enters: ['not-an-image'], build: (): History => small(hex('GIF88a')) },
      { name: 'a PNG one byte off at the end', enters: ['not-an-image'], build: (): History => small('89504e470d0a1a0b') },
      { name: 'a JPEG one byte off', enters: ['not-an-image'], build: (): History => small('ffd8fe') },
      { name: 'an AVI in RIFF', enters: ['not-an-image'], build: (): History => small(`${hex('RIFF')}24000000${hex('AVI ')}`) },
      { name: 'a RIFX WebP', enters: ['not-an-image'], build: (): History => small(`${hex('RIFX')}24000000${hex('WEBP')}`) },
      { name: 'an SVG', enters: ['not-an-image'], build: (): History => small(hex('<svg xmlns="http://www.w3.org/2000/svg">')) },
      { name: 'nothing', enters: ['not-an-image'], build: (): History => small('', 0) },
      { name: 'a PNG cut one byte short', enters: ['not-an-image', 'cut-signature'], build: (): History => small(HEADS[0]!, 7) },
      { name: 'a PNG of exactly 10 MB', enters: ['image/png', 'at-limit-image'], build: (): History => nearLimit(HEADS[0]!, 0) },
    ],
  },
  resolve,
  model: (plan) => model(plan),
  reached: (_plan, _trace, expected) => expected.states.filter((state) => !state.startsWith('over-limit')),
  driver,
  check: (_plan, observations, expected): Verdict => differs('result', TYPE_LAW, observed(observations), expected.result) ?? pass,
  calibrations: [
    {
      name: 'GIF88a accepted',
      law: TYPE_LAW,
      history: { constructed: 'GIF88a' },
      corrupt: (trace) => withValue(trace, { ok: true, type: 'image/gif' }),
    },
    {
      name: 'an SVG accepted',
      law: TYPE_LAW,
      history: { constructed: 'an SVG' },
      corrupt: (trace) => withValue(trace, { ok: true, type: 'image/svg+xml' }),
    },
    {
      name: 'a GIF read by what follows it',
      law: TYPE_LAW,
      history: { constructed: 'a GIF89a with an SVG after it' },
      corrupt: (trace) => withValue(trace, NOT_AN_IMAGE),
    },
  ],
})

const SIZE_LAW = 'an upload is at most 10 MB'
oracleProperty({
  id: 'uploads/size',
  owns: ['worker/uploads.ts#checkUpload', 'worker/uploads.ts#ascii'],
  law: {
    statement:
      'For every byte sequence over 10 × 1024 × 1024 bytes, checkUpload refuses it with 413 "Images can be up to 10 MB", whatever its first bytes; at or under that it never answers 413.',
    authority:
      "docs/data/routes.md ('up to 10 MB'); worker/api-uploads.test.ts 'up to 10 MB'; decisions Nick (GitHub Reuzehagel) left to the agent, 2026-12-12: 10 MB is 10 × 1024 × 1024 bytes, a file of exactly that size is allowed, and a file over it is refused for its size before its type is looked at",
    limits: 'Lengths between 32 bytes and two below the limit are not generated.',
  },
  histories: {
    arbitrary,
    runs: 100,
    fixedSeeds: [20261212],
    states: ['over-limit-image', 'over-limit-other', 'at-limit-image'],
    constructed: [
      { name: 'a PNG one byte over', enters: ['over-limit-image'], build: (): History => nearLimit(HEADS[0]!, 1) },
      { name: 'text one byte over', enters: ['over-limit-other'], build: (): History => nearLimit(hex('<!DOCTYPE html>'), 1) },
      { name: 'a GIF of exactly 10 MB', enters: ['at-limit-image'], build: (): History => nearLimit(hex('GIF89a'), 0) },
    ],
  },
  resolve,
  model: (plan) => model(plan),
  reached: (_plan, _trace, expected) => expected.states.filter((state) => state.startsWith('over-limit') || state === 'at-limit-image'),
  driver,
  check: (_plan, observations, expected): Verdict => differs('result', SIZE_LAW, observed(observations), expected.result) ?? pass,
  calibrations: [
    {
      name: 'a byte over accepted',
      law: SIZE_LAW,
      history: { constructed: 'a PNG one byte over' },
      corrupt: (trace) => withValue(trace, { ok: true, type: 'image/png' }),
    },
    {
      name: 'text over the limit refused for its type',
      law: SIZE_LAW,
      history: { constructed: 'text one byte over' },
      corrupt: (trace) => withValue(trace, NOT_AN_IMAGE),
    },
    {
      name: 'exactly 10 MB refused',
      law: SIZE_LAW,
      history: { constructed: 'a GIF of exactly 10 MB' },
      corrupt: (trace) => withValue(trace, TOO_LARGE),
    },
  ],
})
