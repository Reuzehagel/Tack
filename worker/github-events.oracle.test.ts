/*
This oracle owns what Tack reads from GitHub's other signed deliveries: a
pull request review, a check run, a commit status, a push and an
installation. It owns `parseReviewEvent`, `parseCheckRunEvent`,
`parseStatusEvent`, `parsePushEvent` and `parseInstallationEvent` in
`worker/github.ts`, checked on what they return.

```ts
parseReviewEvent({ action: 'dismissed', review: { state: 'approved', … }, … }) // → ok, state 'dismissed'
parseReviewEvent({ review: { user: { login: 'Copilot', type: 'Bot', … }, … }, … }) // → ok, bot true
parseReviewEvent({ review: { user: { login: 'claude[bot]', type: 'bot', … }, … }, … }) // → ok, bot false: only 'Bot' is a bot
parseCheckRunEvent({ action: 'created', check_run: { status: 'queued', conclusion: 'success', … }, … }) // → refused: no conclusion before completed
parseCheckRunEvent({ check_run: { html_url: 'http://ci.example', started_at: '2026-12-19 10:00:00Z', … }, … }) // → ok, url and startedAt null
parseStatusEvent({ sha, context: 'ci', state: 'error', repository }) // → ok, as given, url null
parsePushEvent({ ref: 'refs/tags/v1', deleted: false, … }, keys) // → ok, null: not a branch
parsePushEvent({ ref: 'refs/heads/main', commits: [{ message: 'Fix TCK-1\n\nTCK-2', … }], … }, ['TCK']) // → message 'Fix TCK-1', keys TCK-1 and TCK-2
parsePushEvent({ ref: 'refs/heads/tck-4-x', commits: [{ message: 'Fix', distinct: true, … }], … }, ['TCK']) // → keys TCK-4, from the branch
parsePushEvent({ ref: 'refs/heads/tck-4-x', commits: [{ message: 'Fix', distinct: false, … }], … }, ['TCK']) // → no keys: pushed before
parsePushEvent({ ref: 'refs/heads/a/tck-4-x', commits: [{ message: 'Shots of /issues/tck-1', distinct: true, … }], … }, ['TCK'])
  // → keys TCK-4: /tck-1 in a message is a path, a branch name's key counts after / in any case
parseInstallationEvent('installation_repositories', { action: 'added', repositories_added: [{ id, full_name, private }], … }) // → ok, added as given
```

Why does a commit whose message is `Fix TCK-1` on its first line and
`TCK-2` further down keep only `Fix TCK-1` as its message, yet mention both
issues? The message Tack shows is a commit's title, the text before its first
line break; the keys come from the whole message, by the same rule as a pull
request's (a listed project key in any ASCII case, a hyphen and a number with
no leading zero, nothing alphanumeric touching). And why does the same commit
on `tck-4-x` gain TCK-4 in one push and not in another? The branch's keys go
only to a commit GitHub marks `distinct`, new to the repository: merging main
into the branch lists main's commits too, already pushed and not distinct.

Three parts decide the answers. The read set: each event reads a fixed set of
actions (a review's submitted, edited and dismissed; a check run's created,
completed and rerequested; an installation's created, deleted, suspend,
unsuspend and new_permissions_accepted, and installation_repositories' added
and removed) and ignores any other string; a push reads a branch that still
exists and ignores a tag, another ref or a deleted branch; a status has no
action. The repository: `full_name` a non-empty string and `id` a positive
integer, read the same way in every event. The fields: each value Tack keeps
must be there with its type, or the whole delivery is refused with one
message.

For every review body, `parseReviewEvent` ignores an action outside the read
set and otherwise accepts exactly when `pull_request.number` and
`review.user.id` are positive integers, `review.user.login` a non-empty
string, the repository right and, unless the action is dismissed,
`review.state` exactly approved, changes_requested or commented; a dismissal's
state is dismissed whatever the review said, and the reviewer is a bot exactly
when `review.user.type` is the string `Bot`: any other value, another case or
none at all reads as a person and never refuses the body, so an odd payload
still records its review. For every check run body,
`parseCheckRunEvent` accepts a read action exactly when `check_run.id` is a
positive integer, `head_sha` 40 or 64 lowercase hex digits, `name` a
non-empty string, `status` one of GitHub's six, `conclusion` null until the
status is completed and then one of GitHub's nine, and the repository right.
For every status body, `parseStatusEvent` accepts exactly when `sha` is a
commit, `context` a non-empty string, `state` pending, success, failure or
error and the repository right. Each accepted check run and status also
carries its link to its run: `html_url` (a status's `target_url`) when it is
a string starting `https://`, else null; and a check run carries
`started_at` and `completed_at` only when each is a UTC time, digits as
`YYYY-MM-DDTHH:MM:SS`, an optional `.` and one or more digits, then `Z`,
else null. A link or a time that isn't one never refuses the body: the check
still counts, without its link or duration. For every push body and list of project keys,
`parsePushEvent` needs `ref` a string and `deleted` true or false, ignores
anything but a live branch, and otherwise accepts exactly when the repository
is right and `commits` is a list whose every commit has an `id` that is a
commit, a string `message`, a `url` starting `https://`, `distinct` true or
false and an `author` object whose `username` is a non-empty string, null or
absent; each commit comes back with its title, its author's username or null,
and its keys: its message's, but for one right after `/` that isn't in
capitals (a path), and the branch name's when it is distinct. For
every event name and installation body, `parseInstallationEvent` ignores
another event or an action outside its event's set, and otherwise accepts
exactly when `installation.id` is a positive integer, `installation.account`
has a non-empty `login` and `type`, and, for installation_repositories,
`repositories_added` and `repositories_removed` are lists of repositories
with a positive `id`, a non-empty `full_name` and `private` true or false.
Every parser refuses a body that isn't a JSON object, or (but a status or a
push) has no string action, and never throws. The sources are GitHub's webhook events
and payloads (pull_request_review, check_run, status, push, installation,
installation_repositories) and decisions by Nick (GitHub Reuzehagel):
2026-12-14, these five laws as proposed; 2026-12-15 (TCK-20), a reviewer is a
bot exactly when GitHub's `review.user.type` is `Bot`; 2026-12-18 (TCK-13), a
distinct commit also mentions the keys its branch name mentions; 2026-12-19
(TCK-69), a check's https link and UTC times, else null, never refusing;
2026-12-19 (TCK-99), a message's key right after `/` counts only in capitals.

The models walk the fields of the plan, which the drivers turn into JSON text
and parse, so the bodies are what `request.json()` gives. The push model
finds keys with `keysIn` from `github-keys.oracle.model.ts`, the same code point
walk the pull request oracle uses, on the message and the branch name, and
compares each commit's keys sorted, so their order is free and a repeat
shows. The checks compare the whole result.

Limits. Bodies are bounded mutations of one payload shape per event, not
every JSON value; duplicate JSON keys are not generated. A push holds at most
three commits, with messages of up to six tokens, on one of a few branch
names.
*/
import fc from 'fast-check'
import { differs, oracleProperty, pass, type Observation, type Verdict } from '@tanstack/oracles'
import { parseCheckRunEvent, parseInstallationEvent, parsePushEvent, parseReviewEvent, parseStatusEvent } from './github'
import { keysIn } from './github-keys.oracle.model'

const DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-14: the review, check run, status, push and installation laws as proposed; a dismissal reads as dismissed, a conclusion is null until completed, and a push link comes from commit messages only'
const BOT_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-15 (TCK-20): a reviewer is a bot exactly when review.user.type is the string Bot; any other value, missing included, is a person and does not refuse the body'
const BRANCH_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-18 (TCK-13): a commit GitHub marks distinct also mentions the keys its branch name mentions, by the same rule as a message; one that is not distinct gets only its message keys'
const PATHS_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-19 (TCK-99): in a title, body or commit message, a key right after / does not count unless it is in capitals; branch names unchanged'
const LINK_DECISION =
  'Decision by Nick (GitHub Reuzehagel), 2026-12-19 (TCK-69): a check run returns url (html_url when it starts https://, else null) and startedAt and completedAt (UTC times, else null); a status returns url (target_url when it starts https://, else null); none of them ever refuses the body'
const ERR = 'Not an event Tack can read'

const withValue = (trace: ReadonlyArray<Observation>, checkpoint: string, value: unknown) =>
  trace.map((observation) => (observation.checkpoint === checkpoint ? { ...observation, value } : observation))
const observed = (observations: ReadonlyArray<Observation>, checkpoint: string) =>
  observations.find((observation) => observation.checkpoint === checkpoint)?.value

type Json = string | number | boolean | null | undefined | Json[] | { [key: string]: Json }
type Outcome = { ok: true; value: unknown } | { ok: false; error: string }

const field = <T extends Json>(right: fc.Arbitrary<T>, wrong: Json[]) =>
  fc.oneof({ arbitrary: right as fc.Arbitrary<Json>, weight: 12 }, { arbitrary: fc.constantFrom<Json>(...wrong), weight: 1 })
const shapeOf = <T extends string>(right: T, wrong: T[]) =>
  fc.oneof({ arbitrary: fc.constant(right), weight: 30 }, { arbitrary: fc.constantFrom(...wrong), weight: 1 })
const bodyShape = shapeOf<'object' | 'array' | 'null' | 'string'>('object', ['array', 'null', 'string'])
// An action: one the event reads, another string (another of GitHub's, another case, a prototype name), or none.
const actionOf = (read: string[], others: string[]) =>
  fc.oneof(
    { arbitrary: fc.constantFrom<Json>(...read), weight: 10 },
    { arbitrary: fc.constantFrom<Json>(...others, 'toString', ''), weight: 3 },
    { arbitrary: fc.constantFrom<Json>(undefined, null, 42), weight: 1 },
  )

const hexDigit = fc.constantFrom(...'0123456789abcdef')
const sha = fc.oneof(fc.string({ unit: hexDigit, minLength: 40, maxLength: 40 }), fc.string({ unit: hexDigit, minLength: 64, maxLength: 64 }))
const SHA = 'b'.repeat(40)
const wrongShas: Json[] = ['B'.repeat(40), 'b'.repeat(39), 'b'.repeat(41), 'b'.repeat(65), 'z'.repeat(40), '', null, undefined, 7]
const id = fc.integer({ min: 1, max: 2 ** 31 })
const wrongIds: Json[] = [0, -2, 2.5, '9', null, undefined, false]
const name = fc.constantFrom('ci / test', 'build', 'é', 'a')

const isText = (value: Json): value is string => typeof value === 'string'
const isFilled = (value: Json): value is string => isText(value) && value !== ''
const isId = (value: Json): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1
const isSha = (value: Json): value is string =>
  isText(value) && (value.length === 40 || value.length === 64) && [...value].every((c) => '0123456789abcdef'.includes(c))

// A check's link and times (LINK_DECISION): kept ones, near misses that come back null, and absent or null.
const link = fc.oneof(
  { arbitrary: fc.constantFrom<Json>('https://github.com/Reuzehagel/Tack/runs/9001', 'https://ci.example.com/build/7', 'https://'), weight: 6 },
  {
    arbitrary: fc.constantFrom<Json>('http://ci.example.com', 'HTTPS://github.com', ' https://x', 'https:/x', 'javascript:alert(1)', '', 5, {
      href: 'https://x',
    }),
    weight: 3,
  },
  { arbitrary: fc.constantFrom<Json>(null, undefined), weight: 2 },
)
const time = fc.oneof(
  { arbitrary: fc.constantFrom<Json>('2026-12-19T10:00:00Z', '2026-12-19T10:03:05.123Z', '1999-01-31T23:59:59.5Z'), weight: 6 },
  {
    arbitrary: fc.constantFrom<Json>(
      '2026-12-19T10:00:00',
      '2026-12-19 10:00:00Z',
      '2026-12-19T10:00:00+01:00',
      '2026-12-19T10:00:00.Z',
      'x2026-12-19T10:00:00Z',
      '2026-12-19T10:00:00Zx',
      '2026-1a-19T10:00:00Z',
      '2026-12-19T10:00:00.1aZ',
      '2026-12-19T10:00:00.1.2Z',
      '',
      5,
    ),
    weight: 3,
  },
  { arbitrary: fc.constantFrom<Json>(null, undefined), weight: 2 },
)
// From LINK_DECISION: a link is the text when its first eight characters are https://, else null.
const linkOf = (value: Json) => (isText(value) && value.slice(0, 8) === 'https://' ? value : null)
// From LINK_DECISION: a UTC time is the text when it ends in Z and before that has digits and separators in the shape
// below, then optionally a dot and one or more digits; else null.
const DIGITS = '0123456789'
const TIME_SHAPE = 'dddd-dd-ddTdd:dd:dd'
function timeOf(value: Json) {
  if (!isText(value) || value.at(-1) !== 'Z') return null
  const [main = '', fraction, ...more] = value.slice(0, -1).split('.')
  const shaped = main.length === TIME_SHAPE.length && [...TIME_SHAPE].every((c, i) => (c === 'd' ? DIGITS.includes(main[i]!) : main[i] === c))
  const fractionRight = fraction === undefined || (fraction !== '' && [...fraction].every((c) => DIGITS.includes(c)))
  return shaped && fractionRight && more.length === 0 ? value : null
}
// Reach: a link kept, or one sent (not null or absent) that came back null; the same for times.
const sent = (value: Json) => value !== null && value !== undefined
const linkStates = (given: Json, kept: string | null) => (kept !== null ? ['link-kept'] : sent(given) ? ['link-dropped'] : [])
const timeStates = (given: Json[], kept: (string | null)[]) => [
  ...(kept.some((one) => one !== null) ? ['time-kept'] : []),
  ...(given.some((one, i) => sent(one) && kept[i] === null) ? ['time-dropped'] : []),
]

// The repository part every event shares.
type RepositoryChoice = { repository: 'object' | 'missing' | 'null'; repo: Json; repoId: Json }
const repositoryArbitraries = {
  repository: shapeOf<'object' | 'missing' | 'null'>('object', ['missing', 'null']),
  repo: field(fc.constantFrom('Reuzehagel/Tack', 'a/b'), ['', 5, null, undefined]),
  repoId: field(id, wrongIds),
}
const repositoryJson = (h: RepositoryChoice): Json => (h.repository === 'null' ? null : { full_name: h.repo, id: h.repoId })
const repositoryRight = (h: RepositoryChoice) => h.repository === 'object' && isFilled(h.repo) && isId(h.repoId)
const RIGHT_REPOSITORY: RepositoryChoice = { repository: 'object', repo: 'Reuzehagel/Tack', repoId: 7701 }

// A body as JSON text, the way GitHub sends it; a shape other than object stands in for the event.
function asText(shape: 'object' | 'array' | 'null' | 'string', event: Record<string, Json>) {
  if (shape === 'null') return 'null'
  if (shape === 'string') return JSON.stringify('event')
  if (shape === 'array') return JSON.stringify([event])
  return JSON.stringify(event)
}
const refused = (state: string) => ({ outcome: { ok: false as const, error: ERR }, states: [state] })
const ignored = (state: string) => ({ outcome: { ok: true as const, value: null }, states: [state] })
const accepted = (value: unknown, states: string[]) => ({ outcome: { ok: true as const, value }, states })
// The driver's one call: a result, or what it threw.
function run(observe: (checkpoint: string, value: unknown) => void, parse: () => unknown) {
  try {
    observe('result', parse())
  } catch (error) {
    observe('result', { threw: String(error) })
  }
}
const sameResult =
  <H>(law: string) =>
  (_h: H, observations: ReadonlyArray<Observation>, expected: { outcome: Outcome; states: string[] }): Verdict =>
    differs('result', law, observed(observations, 'result'), expected.outcome) ?? pass

// Reviews.

type ReviewHistory = RepositoryChoice & {
  shape: 'object' | 'array' | 'null' | 'string'
  action: Json
  pullRequest: 'object' | 'missing'
  number: Json
  review: 'object' | 'missing' | 'null'
  user: 'object' | 'missing'
  login: Json
  reviewerId: Json
  // review.user.type: GitHub's three account types, then near misses (another case, empty, not a string, absent).
  userType: Json
  state: Json
}
const REVIEW_ACTIONS = ['submitted', 'edited', 'dismissed']
const USER_TYPES = ['Bot', 'User', 'Organization']
const REVIEW_STATES = ['approved', 'changes_requested', 'commented']
const reviewArbitrary: fc.Arbitrary<ReviewHistory> = fc.record({
  shape: bodyShape,
  action: actionOf(REVIEW_ACTIONS, ['requested', 'Submitted']),
  pullRequest: shapeOf<'object' | 'missing'>('object', ['missing']),
  number: field(id, wrongIds),
  review: shapeOf<'object' | 'missing' | 'null'>('object', ['missing', 'null']),
  user: shapeOf<'object' | 'missing'>('object', ['missing']),
  login: field(fc.constantFrom('octocat', 'Reuzehagel'), ['', 5, null, undefined]),
  reviewerId: field(id, wrongIds),
  userType: fc.oneof(
    { arbitrary: fc.constantFrom<Json>(...USER_TYPES), weight: 6 },
    { arbitrary: fc.constantFrom<Json>('bot', 'BOT', 'Bot ', '', null, undefined, 1, true), weight: 2 },
  ),
  state: field(fc.constantFrom(...REVIEW_STATES), ['APPROVED', 'pending', 'dismissed', '', null, undefined, 3]),
  ...repositoryArbitraries,
})
function reviewText(h: ReviewHistory) {
  const event: Record<string, Json> = { action: h.action }
  if (h.pullRequest === 'object') event.pull_request = { number: h.number }
  if (h.review !== 'missing')
    event.review =
      h.review === 'null' ? null : { state: h.state, ...(h.user === 'object' && { user: { login: h.login, id: h.reviewerId, type: h.userType } }) }
  if (h.repository !== 'missing') event.repository = repositoryJson(h)
  return asText(h.shape, event)
}
// From the law: the read set first, then each field, then a dismissal's state, and a bot only by the exact type Bot
// (BOT_DECISION), which never refuses: the reach records which side of that line an accepted reviewer fell on.
function reviewModel(h: ReviewHistory) {
  if (h.shape !== 'object') return refused('not-an-object')
  if (!isText(h.action)) return refused('no-action')
  if (!REVIEW_ACTIONS.includes(h.action)) return ignored('ignored')
  const dismissed = h.action === 'dismissed'
  const right =
    h.pullRequest === 'object' &&
    isId(h.number) &&
    h.review === 'object' &&
    h.user === 'object' &&
    isFilled(h.login) &&
    isId(h.reviewerId) &&
    repositoryRight(h) &&
    (dismissed || (isText(h.state) && REVIEW_STATES.includes(h.state)))
  if (!right) return refused('refused-field')
  const bot = h.userType === 'Bot'
  return accepted(
    {
      action: h.action,
      repo: h.repo,
      repoId: h.repoId,
      number: h.number,
      reviewer: h.login,
      reviewerId: h.reviewerId,
      bot,
      state: dismissed ? 'dismissed' : h.state,
    },
    [
      dismissed ? 'accepted-dismissed' : 'accepted-review',
      bot ? 'reviewer-bot' : isText(h.userType) && USER_TYPES.includes(h.userType) ? 'reviewer-person' : 'reviewer-odd-type',
    ],
  )
}
const RIGHT_REVIEW: ReviewHistory = {
  shape: 'object',
  action: 'submitted',
  pullRequest: 'object',
  number: 44,
  review: 'object',
  user: 'object',
  login: 'octocat',
  reviewerId: 583231,
  userType: 'User',
  state: 'approved',
  ...RIGHT_REPOSITORY,
}

const REVIEW_LAW = 'reviews'
oracleProperty({
  id: 'github/reviews',
  owns: ['worker/github.ts#parseReviewEvent'],
  law: {
    statement:
      'For every body, parseReviewEvent refuses a non-object or one without a string action, ignores (ok, null) an action other than submitted, edited and dismissed, and otherwise accepts exactly when pull_request.number and review.user.id are positive integers, review.user.login is a non-empty string, repository.full_name a non-empty string and repository.id a positive integer and, unless the action is dismissed, review.state is exactly approved, changes_requested or commented; it returns them as given, with state dismissed for a dismissal, and bot true exactly when review.user.type is the string Bot (anything else, missing included, is a person), and never throws.',
    authority: `GitHub docs, pull_request_review webhook (action, review.state, review.user, pull_request.number; review.user.type Bot, User or Organization); ${DECISION}; ${BOT_DECISION}`,
    limits: 'Bodies are bounded mutations of one payload shape. Duplicate JSON keys are not generated.',
  },
  histories: {
    arbitrary: reviewArbitrary,
    runs: 200,
    fixedSeeds: [20261214],
    states: [
      'accepted-review',
      'accepted-dismissed',
      'reviewer-bot',
      'reviewer-person',
      'reviewer-odd-type',
      'ignored',
      'refused-field',
      'no-action',
      'not-an-object',
    ],
    constructed: [
      { name: 'approved', enters: ['accepted-review', 'reviewer-person'], build: (): ReviewHistory => RIGHT_REVIEW },
      { name: 'approved by a bot', enters: ['accepted-review', 'reviewer-bot'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, userType: 'Bot' }) },
      {
        name: "a bot's review dismissed",
        enters: ['accepted-dismissed', 'reviewer-bot'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: 'dismissed', userType: 'Bot' }),
      },
      {
        name: 'approved by an organization',
        enters: ['accepted-review', 'reviewer-person'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, userType: 'Organization' }),
      },
      {
        name: 'type in lowercase',
        enters: ['accepted-review', 'reviewer-odd-type'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, userType: 'bot' }),
      },
      { name: 'no type', enters: ['accepted-review', 'reviewer-odd-type'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, userType: undefined }) },
      {
        name: 'type not a string',
        enters: ['accepted-review', 'reviewer-odd-type'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, userType: true }),
      },
      {
        name: 'changes requested, edited',
        enters: ['accepted-review'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: 'edited', state: 'changes_requested' }),
      },
      { name: 'dismissed after approving', enters: ['accepted-dismissed'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: 'dismissed' }) },
      {
        name: 'dismissed with any state',
        enters: ['accepted-dismissed'],
        build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: 'dismissed', state: 3 }),
      },
      { name: 'uppercase state', enters: ['refused-field'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, state: 'APPROVED' }) },
      { name: 'submitted as dismissed', enters: ['refused-field'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, state: 'dismissed' }) },
      { name: 'no reviewer id', enters: ['refused-field'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, reviewerId: undefined }) },
      { name: 'no repository id', enters: ['refused-field'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, repoId: null }) },
      { name: 'requested', enters: ['ignored'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: 'requested', review: 'missing' }) },
      { name: 'no action', enters: ['no-action'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, action: undefined }) },
      { name: 'an array', enters: ['not-an-object'], build: (): ReviewHistory => ({ ...RIGHT_REVIEW, shape: 'array' }) },
    ],
  },
  model: (h) => reviewModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: (h, observe) => run(observe, () => parseReviewEvent(JSON.parse(reviewText(h)))),
  check: sameResult<ReviewHistory>(REVIEW_LAW),
  calibrations: [
    {
      name: 'a dismissal keeps the review state',
      law: REVIEW_LAW,
      history: { constructed: 'dismissed after approving' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'dismissed',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            number: 44,
            reviewer: 'octocat',
            reviewerId: 583231,
            bot: false,
            state: 'approved',
          },
        }),
    },
    {
      name: 'uppercase lowered',
      law: REVIEW_LAW,
      history: { constructed: 'uppercase state' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'submitted',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            number: 44,
            reviewer: 'octocat',
            reviewerId: 583231,
            bot: false,
            state: 'approved',
          },
        }),
    },
    {
      name: 'a bot read as a person',
      law: REVIEW_LAW,
      history: { constructed: 'approved by a bot' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'submitted',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            number: 44,
            reviewer: 'octocat',
            reviewerId: 583231,
            bot: false,
            state: 'approved',
          },
        }),
    },
    {
      name: 'a lowercase type read as a bot',
      law: REVIEW_LAW,
      history: { constructed: 'type in lowercase' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'submitted',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            number: 44,
            reviewer: 'octocat',
            reviewerId: 583231,
            bot: true,
            state: 'approved',
          },
        }),
    },
    {
      name: 'a missing type refused',
      law: REVIEW_LAW,
      history: { constructed: 'no type' },
      corrupt: (trace) => withValue(trace, 'result', { ok: false, error: ERR }),
    },
  ],
})

// Check runs.

const CHECK_ACTIONS = ['created', 'completed', 'rerequested']
const CHECK_STATUSES = ['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending']
const CONCLUSIONS = ['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required', 'stale', 'startup_failure']
type CheckHistory = RepositoryChoice & {
  shape: 'object' | 'array' | 'null' | 'string'
  action: Json
  checkRun: 'object' | 'missing'
  checkId: Json
  sha: Json
  name: Json
  status: Json
  conclusion: Json
  htmlUrl: Json
  startedAt: Json
  completedAt: Json
}
const checkArbitrary: fc.Arbitrary<CheckHistory> = fc.record({
  htmlUrl: link,
  startedAt: time,
  completedAt: time,
  shape: bodyShape,
  action: actionOf(CHECK_ACTIONS, ['requested_action', 'Completed']),
  checkRun: shapeOf<'object' | 'missing'>('object', ['missing']),
  checkId: field(id, wrongIds),
  sha: field(sha, wrongShas),
  name: field(name, ['', 4, null, undefined]),
  status: field(fc.constantFrom(...CHECK_STATUSES), ['done', 'Completed', '', null, undefined]),
  conclusion: fc.oneof(
    { arbitrary: fc.constant<Json>(null), weight: 6 },
    { arbitrary: fc.constantFrom<Json>(...CONCLUSIONS), weight: 6 },
    { arbitrary: fc.constantFrom<Json>('passed', 'Success', '', 5, undefined), weight: 1 },
  ),
  ...repositoryArbitraries,
})
function checkText(h: CheckHistory) {
  const event: Record<string, Json> = { action: h.action }
  if (h.checkRun === 'object')
    event.check_run = {
      id: h.checkId,
      head_sha: h.sha,
      name: h.name,
      status: h.status,
      conclusion: h.conclusion,
      html_url: h.htmlUrl,
      started_at: h.startedAt,
      completed_at: h.completedAt,
    }
  if (h.repository !== 'missing') event.repository = repositoryJson(h)
  return asText(h.shape, event)
}
function checkModel(h: CheckHistory) {
  if (h.shape !== 'object') return refused('not-an-object')
  if (!isText(h.action)) return refused('no-action')
  if (!CHECK_ACTIONS.includes(h.action)) return ignored('ignored')
  const completed = h.status === 'completed'
  const right =
    h.checkRun === 'object' &&
    isId(h.checkId) &&
    isSha(h.sha) &&
    isFilled(h.name) &&
    isText(h.status) &&
    CHECK_STATUSES.includes(h.status) &&
    (completed ? isText(h.conclusion) && CONCLUSIONS.includes(h.conclusion) : h.conclusion === null) &&
    repositoryRight(h)
  if (!right) return refused('refused-field')
  // LINK_DECISION: the link and times never refuse; each is kept or null on its own.
  const [url, startedAt, completedAt] = [linkOf(h.htmlUrl), timeOf(h.startedAt), timeOf(h.completedAt)]
  return accepted(
    {
      action: h.action,
      repo: h.repo,
      repoId: h.repoId,
      id: h.checkId,
      headSha: h.sha,
      name: h.name,
      status: h.status,
      conclusion: h.conclusion,
      url,
      startedAt,
      completedAt,
    },
    [
      completed ? 'accepted-completed' : 'accepted-running',
      ...linkStates(h.htmlUrl, url),
      ...timeStates([h.startedAt, h.completedAt], [startedAt, completedAt]),
    ],
  )
}
const RIGHT_CHECK: CheckHistory = {
  shape: 'object',
  action: 'completed',
  checkRun: 'object',
  checkId: 9001,
  sha: SHA,
  name: 'ci / test',
  status: 'completed',
  conclusion: 'failure',
  htmlUrl: 'https://github.com/Reuzehagel/Tack/runs/9001',
  startedAt: '2026-12-19T10:00:00Z',
  completedAt: '2026-12-19T10:03:05.123Z',
  ...RIGHT_REPOSITORY,
}

const CHECK_LAW = 'check runs'
oracleProperty({
  id: 'github/check-runs',
  owns: ['worker/github.ts#parseCheckRunEvent'],
  law: {
    statement:
      'For every body, parseCheckRunEvent refuses a non-object or one without a string action, ignores (ok, null) an action other than created, completed and rerequested, and otherwise accepts exactly when check_run.id is a positive integer, head_sha 40 or 64 lowercase hex digits, name a non-empty string, status one of queued, in_progress, completed, waiting, requested and pending, conclusion null unless the status is completed and then one of success, failure, neutral, cancelled, skipped, timed_out, action_required, stale and startup_failure, and the repository has a non-empty full_name and a positive integer id; it returns them as given, plus url, html_url when it is a string starting https:// and else null, and startedAt and completedAt, started_at and completed_at each when it is a UTC time (YYYY-MM-DDTHH:MM:SS in ASCII digits, an optional dot and one or more digits, then Z) and else null, none of which refuses the body; and it never throws.',
    authority: `GitHub docs, check_run webhook and the check run object (status, conclusion, html_url, started_at, completed_at); ${DECISION}; ${LINK_DECISION}`,
    limits:
      'Bodies are bounded mutations of one payload shape. Duplicate JSON keys are not generated. Links and times come from a few kept values and near misses, not every string.',
  },
  histories: {
    arbitrary: checkArbitrary,
    runs: 200,
    fixedSeeds: [20261214],
    states: [
      'accepted-completed',
      'accepted-running',
      'ignored',
      'refused-field',
      'no-action',
      'not-an-object',
      'link-kept',
      'link-dropped',
      'time-kept',
      'time-dropped',
    ],
    constructed: [
      { name: 'failed', enters: ['accepted-completed', 'link-kept', 'time-kept'], build: (): CheckHistory => RIGHT_CHECK },
      {
        name: 'an http link and a time with a space',
        enters: ['accepted-completed', 'link-dropped', 'time-dropped'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, htmlUrl: 'http://ci.example.com', startedAt: '2026-12-19 10:00:00Z' }),
      },
      {
        name: 'running with no link or finish',
        enters: ['accepted-running', 'time-kept'],
        build: (): CheckHistory => ({
          ...RIGHT_CHECK,
          action: 'created',
          status: 'in_progress',
          conclusion: null,
          htmlUrl: undefined,
          completedAt: null,
        }),
      },
      {
        name: 'queued',
        enters: ['accepted-running'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, action: 'created', status: 'queued', conclusion: null, sha: 'c'.repeat(64) }),
      },
      {
        name: 'rerequested and running',
        enters: ['accepted-running'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, action: 'rerequested', status: 'in_progress', conclusion: null }),
      },
      {
        name: 'a conclusion before completing',
        enters: ['refused-field'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, status: 'queued', conclusion: 'success' }),
      },
      { name: 'completed with no conclusion', enters: ['refused-field'], build: (): CheckHistory => ({ ...RIGHT_CHECK, conclusion: null }) },
      {
        name: 'no conclusion field',
        enters: ['refused-field'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, status: 'queued', conclusion: undefined }),
      },
      { name: 'an unknown status', enters: ['refused-field'], build: (): CheckHistory => ({ ...RIGHT_CHECK, status: 'done' }) },
      { name: 'an empty name', enters: ['refused-field'], build: (): CheckHistory => ({ ...RIGHT_CHECK, name: '' }) },
      {
        name: 'requested action',
        enters: ['ignored'],
        build: (): CheckHistory => ({ ...RIGHT_CHECK, action: 'requested_action', checkRun: 'missing' }),
      },
      { name: 'no action', enters: ['no-action'], build: (): CheckHistory => ({ ...RIGHT_CHECK, action: 42 }) },
      { name: 'null', enters: ['not-an-object'], build: (): CheckHistory => ({ ...RIGHT_CHECK, shape: 'null' }) },
    ],
  },
  model: (h) => checkModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: (h, observe) => run(observe, () => parseCheckRunEvent(JSON.parse(checkText(h)))),
  check: sameResult<CheckHistory>(CHECK_LAW),
  calibrations: [
    {
      name: 'a conclusion kept before completing',
      law: CHECK_LAW,
      history: { constructed: 'a conclusion before completing' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'completed',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            id: 9001,
            headSha: SHA,
            name: 'ci / test',
            status: 'queued',
            conclusion: 'success',
          },
        }),
    },
    {
      name: 'an http link and a spaced time kept',
      law: CHECK_LAW,
      history: { constructed: 'an http link and a time with a space' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            action: 'completed',
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            id: 9001,
            headSha: SHA,
            name: 'ci / test',
            status: 'completed',
            conclusion: 'failure',
            url: 'http://ci.example.com',
            startedAt: '2026-12-19 10:00:00Z',
            completedAt: '2026-12-19T10:03:05.123Z',
          },
        }),
    },
  ],
})

// Commit statuses.

const STATUS_STATES = ['pending', 'success', 'failure', 'error']
type StatusHistory = RepositoryChoice & { shape: 'object' | 'array' | 'null' | 'string'; sha: Json; context: Json; state: Json; targetUrl: Json }
const statusArbitrary: fc.Arbitrary<StatusHistory> = fc.record({
  shape: bodyShape,
  targetUrl: link,
  sha: field(sha, wrongShas),
  context: field(name, ['', 4, null, undefined]),
  state: field(fc.constantFrom(...STATUS_STATES), ['Success', 'ok', 'completed', '', null, undefined]),
  ...repositoryArbitraries,
})
function statusText(h: StatusHistory) {
  const event: Record<string, Json> = { sha: h.sha, context: h.context, state: h.state, target_url: h.targetUrl }
  if (h.repository !== 'missing') event.repository = repositoryJson(h)
  return asText(h.shape, event)
}
function statusModel(h: StatusHistory) {
  if (h.shape !== 'object') return refused('not-an-object')
  const right = isSha(h.sha) && isFilled(h.context) && isText(h.state) && STATUS_STATES.includes(h.state) && repositoryRight(h)
  if (!right) return refused('refused-field')
  // LINK_DECISION: the link never refuses; it is kept or null.
  const url = linkOf(h.targetUrl)
  return accepted({ repo: h.repo, repoId: h.repoId, sha: h.sha, context: h.context, state: h.state, url }, [
    'accepted',
    ...linkStates(h.targetUrl, url),
  ])
}
const RIGHT_STATUS: StatusHistory = {
  shape: 'object',
  sha: SHA,
  context: 'build',
  state: 'error',
  targetUrl: 'https://ci.example.com/build/7',
  ...RIGHT_REPOSITORY,
}

const STATUS_LAW = 'statuses'
oracleProperty({
  id: 'github/statuses',
  owns: ['worker/github.ts#parseStatusEvent'],
  law: {
    statement:
      'For every body, parseStatusEvent accepts exactly when it is an object whose sha is 40 or 64 lowercase hex digits, context a non-empty string, state pending, success, failure or error, and whose repository has a non-empty full_name and a positive integer id; it returns them as given, plus url, target_url when it is a string starting https:// and else null, which never refuses the body; it refuses the rest with one message, and never throws.',
    authority: `GitHub docs, status webhook (sha, context, state, target_url, repository); ${DECISION}; ${LINK_DECISION}`,
    limits:
      'Bodies are bounded mutations of one payload shape. Duplicate JSON keys are not generated. Links come from a few kept values and near misses, not every string.',
  },
  histories: {
    arbitrary: statusArbitrary,
    runs: 200,
    fixedSeeds: [20261214],
    states: ['accepted', 'refused-field', 'not-an-object', 'link-kept', 'link-dropped'],
    constructed: [
      { name: 'an error', enters: ['accepted', 'link-kept'], build: (): StatusHistory => RIGHT_STATUS },
      {
        name: 'a javascript link',
        enters: ['accepted', 'link-dropped'],
        build: (): StatusHistory => ({ ...RIGHT_STATUS, targetUrl: 'javascript:alert(1)' }),
      },
      { name: 'success', enters: ['accepted'], build: (): StatusHistory => ({ ...RIGHT_STATUS, state: 'success', sha: 'd'.repeat(64) }) },
      { name: 'a capital state', enters: ['refused-field'], build: (): StatusHistory => ({ ...RIGHT_STATUS, state: 'Success' }) },
      { name: 'a short sha', enters: ['refused-field'], build: (): StatusHistory => ({ ...RIGHT_STATUS, sha: 'b'.repeat(39) }) },
      { name: 'no context', enters: ['refused-field'], build: (): StatusHistory => ({ ...RIGHT_STATUS, context: undefined }) },
      { name: 'no repository', enters: ['refused-field'], build: (): StatusHistory => ({ ...RIGHT_STATUS, repository: 'missing' }) },
      { name: 'a string', enters: ['not-an-object'], build: (): StatusHistory => ({ ...RIGHT_STATUS, shape: 'string' }) },
    ],
  },
  model: (h) => statusModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: (h, observe) => run(observe, () => parseStatusEvent(JSON.parse(statusText(h)))),
  check: sameResult<StatusHistory>(STATUS_LAW),
  calibrations: [
    {
      name: 'a capital state accepted',
      law: STATUS_LAW,
      history: { constructed: 'a capital state' },
      corrupt: (trace) =>
        withValue(trace, 'result', { ok: true, value: { repo: 'Reuzehagel/Tack', repoId: 7701, sha: SHA, context: 'build', state: 'Success' } }),
    },
    {
      name: 'a javascript link kept',
      law: STATUS_LAW,
      history: { constructed: 'a javascript link' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: { repo: 'Reuzehagel/Tack', repoId: 7701, sha: SHA, context: 'build', state: 'error', url: 'javascript:alert(1)' },
        }),
    },
  ],
})

// Pushes. A message is built from key-like tokens and the characters around them, line breaks included.

type Token = { kind: 'key'; project: string; lower: boolean; number: string } | { kind: 'text'; text: string }
const tokenArbitrary = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant('key' as const),
      project: fc.constantFrom('TCK', 'WEB', 'XYZ'),
      lower: fc.boolean(),
      number: fc.constantFrom('1', '12', '012', '7'),
    }),
    weight: 3,
  },
  {
    arbitrary: fc.record({ kind: fc.constant('text' as const), text: fc.constantFrom(' ', '\n', '\r\n', '\r', 'fix', 'a', '9', '-', 'K', '/') }),
    weight: 4,
  },
) as fc.Arbitrary<Token>
const renderToken = (token: Token) =>
  token.kind === 'text' ? token.text : `${token.lower ? token.project.toLowerCase() : token.project}-${token.number}`
type CommitHistory = {
  sha: Json
  message: Token[] | 'null' | 'number' | 'missing'
  url: Json
  distinct: Json
  author: 'object' | 'missing' | 'string'
  username: Json
}
type PushHistory = RepositoryChoice & {
  shape: 'object' | 'array' | 'null' | 'string'
  ref: Json
  deleted: Json
  commitList: 'array' | 'missing' | 'object'
  commits: CommitHistory[]
  projects: string[]
}
const commitArbitrary: fc.Arbitrary<CommitHistory> = fc.record({
  sha: field(sha, wrongShas),
  message: fc.oneof(
    { arbitrary: fc.array(tokenArbitrary, { maxLength: 6 }) as fc.Arbitrary<CommitHistory['message']>, weight: 12 },
    { arbitrary: fc.constantFrom<CommitHistory['message']>('null', 'number', 'missing'), weight: 1 },
  ),
  url: field(fc.constantFrom('https://github.com/a/b/commit/1', 'https://x'), ['http://x', '', null, undefined]),
  distinct: field(fc.boolean(), ['true', 0, null, undefined]),
  author: shapeOf<'object' | 'missing' | 'string'>('object', ['missing', 'string']),
  username: fc.oneof(
    { arbitrary: fc.constantFrom<Json>('octocat', 'Reuzehagel'), weight: 8 },
    { arbitrary: fc.constantFrom<Json>(null, undefined), weight: 3 },
    { arbitrary: fc.constantFrom<Json>('', 5, true), weight: 1 },
  ),
})
const pushArbitrary: fc.Arbitrary<PushHistory> = fc.record({
  shape: bodyShape,
  ref: fc.oneof(
    // Branch names with no key, a key, a key after a folder, two keys, a key of an unlisted project, a leading zero.
    {
      arbitrary: fc.constantFrom<Json>(
        'refs/heads/main',
        'refs/heads/tck-12-fix',
        'refs/heads/a/b',
        'refs/heads/nick/WEB-7',
        'refs/heads/a/tck-12-x',
        'refs/heads/tck-1-and-web-12',
        'refs/heads/xyz-1-x',
        'refs/heads/tck-012',
      ),
      weight: 10,
    },
    { arbitrary: fc.constantFrom<Json>('refs/tags/v1', 'refs/heads/', 'refs/pull/1/head', 'main', 'REFS/HEADS/main'), weight: 3 },
    { arbitrary: fc.constantFrom<Json>(5, null, undefined), weight: 1 },
  ),
  deleted: fc.oneof(
    { arbitrary: fc.constant<Json>(false), weight: 8 },
    { arbitrary: fc.constantFrom<Json>(true, 'false', 0, null, undefined), weight: 2 },
  ),
  commitList: shapeOf<'array' | 'missing' | 'object'>('array', ['missing', 'object']),
  commits: fc.array(commitArbitrary, { maxLength: 3 }),
  projects: fc.subarray(['TCK', 'WEB']),
  ...repositoryArbitraries,
})
const messageOf = (message: CommitHistory['message']): Json =>
  Array.isArray(message) ? message.map(renderToken).join('') : message === 'null' ? null : message === 'number' ? 12 : undefined
function pushText(h: PushHistory) {
  const commits = h.commits.map((commit) => ({
    id: commit.sha,
    message: messageOf(commit.message),
    url: commit.url,
    distinct: commit.distinct,
    ...(commit.author === 'object' && { author: { name: 'Someone', username: commit.username } }),
    ...(commit.author === 'string' && { author: 'Someone' }),
  }))
  const event: Record<string, Json> = { ref: h.ref, deleted: h.deleted }
  if (h.commitList !== 'missing') event.commits = h.commitList === 'array' ? commits : { 0: commits[0] }
  if (h.repository !== 'missing') event.repository = repositoryJson(h)
  return asText(h.shape, event)
}
const BRANCH = 'refs/heads/'
function pushModel(h: PushHistory) {
  if (h.shape !== 'object') return refused('not-an-object')
  if (!isText(h.ref) || typeof h.deleted !== 'boolean') return refused('refused-field')
  if (h.deleted) return ignored('ignored-deleted')
  if (!h.ref.startsWith(BRANCH) || h.ref.length === BRANCH.length) return ignored('ignored-ref')
  if (h.commitList !== 'array' || !repositoryRight(h)) return refused('refused-field')
  const branch = h.ref.slice(BRANCH.length)
  const branchKeys = keysIn(branch, h.projects, true).found
  const commits = []
  // Reach only: a commit gains a branch key its message lacks, or is denied one because it was pushed before.
  let gained = false
  let withheld = false
  for (const commit of h.commits) {
    const message = messageOf(commit.message)
    const username = commit.username === undefined || commit.username === null ? null : isFilled(commit.username) ? commit.username : false
    if (
      !isSha(commit.sha) ||
      !isText(message) ||
      !isText(commit.url) ||
      !commit.url.startsWith('https://') ||
      typeof commit.distinct !== 'boolean' ||
      commit.author !== 'object' ||
      username === false
    ) {
      return refused('refused-field')
    }
    // Branch keys go to a distinct commit only (BRANCH_DECISION); a key in both counts once.
    const messageKeys = keysIn(message, h.projects).found
    const keys = new Set([...messageKeys, ...(commit.distinct ? branchKeys : [])])
    if (branchKeys.some((key) => !messageKeys.includes(key))) {
      if (commit.distinct) gained = true
      else withheld = true
    }
    commits.push({ sha: commit.sha, message: message.split(/[\n\r]/)[0]!, url: commit.url, author: username, keys: [...keys].sort() })
  }
  const states = [commits.length ? 'accepted-commits' : 'accepted-empty']
  if (commits.some((commit) => commit.keys.length)) states.push('commit-keys')
  if (gained) states.push('branch-keys')
  if (withheld) states.push('pushed-before')
  if (h.commits.some((commit) => /[\n\r]/.test(String(messageOf(commit.message))))) states.push('multi-line')
  if (h.commits.some((commit) => keysIn(String(messageOf(commit.message)), h.projects).paths.length)) states.push('message-path')
  // A distinct commit gains a branch key after / in lowercase, which a message would leave out.
  if (h.commits.some((commit) => commit.distinct) && keysIn(branch, h.projects).paths.length) states.push('branch-folder')
  return accepted({ repo: h.repo, repoId: h.repoId, branch, commits }, states)
}
const RIGHT_COMMIT: CommitHistory = {
  sha: SHA,
  message: [
    { kind: 'text', text: 'fix' },
    { kind: 'text', text: ' ' },
    { kind: 'key', project: 'TCK', lower: false, number: '1' },
    { kind: 'text', text: '\n' },
    { kind: 'text', text: '\n' },
    { kind: 'key', project: 'TCK', lower: true, number: '12' },
  ],
  url: 'https://github.com/a/b/commit/1',
  distinct: true,
  author: 'object',
  username: 'octocat',
}
const RIGHT_PUSH: PushHistory = {
  shape: 'object',
  ref: 'refs/heads/tck-12-fix',
  deleted: false,
  commitList: 'array',
  commits: [RIGHT_COMMIT],
  projects: ['TCK'],
  ...RIGHT_REPOSITORY,
}
// Each commit's keys sorted, so their order is free and a repeat still shows.
const sortedKeys = (result: unknown) => {
  const value = (result as { ok?: boolean; value?: { commits?: { keys?: unknown }[] } } | undefined)?.value
  if (!value || !Array.isArray(value.commits)) return result
  return {
    ...(result as object),
    value: {
      ...value,
      commits: value.commits.map((commit) => (Array.isArray(commit?.keys) ? { ...commit, keys: [...(commit.keys as string[])].sort() } : commit)),
    },
  }
}

// The observed push with its first commit's keys swapped, for a calibration that gets only the keys wrong.
const withKeys = (trace: ReadonlyArray<Observation>, keys: string[]) => {
  const result = observed(trace, 'result') as { value: { commits: object[] } }
  const [first, ...rest] = result.value.commits
  return withValue(trace, 'result', { ...result, value: { ...result.value, commits: [{ ...first, keys }, ...rest] } })
}

const PUSH_LAW = 'pushes'
oracleProperty({
  id: 'github/pushes',
  owns: ['worker/github.ts#parsePushEvent'],
  law: {
    statement:
      'For every body and list of project keys, parsePushEvent refuses a non-object or one whose ref is not a string or whose deleted is not true or false, ignores (ok, null) a deleted ref or one that is not refs/heads/ and a name, and otherwise accepts exactly when the repository has a non-empty full_name and a positive integer id and commits is a list whose every commit has an id of 40 or 64 lowercase hex digits, a string message, a url starting "https://", distinct true or false and an author object whose username is a non-empty string, null or absent; it returns the branch name and each commit with its id, its message up to the first line break, its url, its author\'s username or null, and the issue keys its whole message mentions, but for one right after / whose project key is not in capitals, together with, when the commit is distinct, those its branch name mentions (after / or not), each once, and never throws.',
    authority: `GitHub docs, push webhook (ref, deleted, commits[].id, message, url, distinct, author.username); ${DECISION}; ${BRANCH_DECISION}; ${PATHS_DECISION}`,
    limits: 'Bodies are bounded mutations of one payload shape, with at most three commits, messages of up to six tokens and seven branch names.',
  },
  histories: {
    arbitrary: pushArbitrary,
    runs: 200,
    fixedSeeds: [20261214],
    states: [
      'accepted-commits',
      'accepted-empty',
      'commit-keys',
      'branch-keys',
      'pushed-before',
      'multi-line',
      'message-path',
      'branch-folder',
      'ignored-deleted',
      'ignored-ref',
      'refused-field',
      'not-an-object',
    ],
    constructed: [
      { name: 'a commit with two keys', enters: ['accepted-commits', 'commit-keys', 'multi-line'], build: (): PushHistory => RIGHT_PUSH },
      {
        name: 'a branch key on a new commit',
        enters: ['accepted-commits', 'commit-keys', 'branch-keys'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [{ ...RIGHT_COMMIT, message: [{ kind: 'text', text: 'fix' }] }] }),
      },
      {
        name: 'two branch keys beside a message key',
        enters: ['accepted-commits', 'commit-keys', 'branch-keys'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, ref: 'refs/heads/tck-1-and-web-12', projects: ['TCK', 'WEB'] }),
      },
      {
        name: 'a path in the message, a folder in the branch',
        enters: ['accepted-commits', 'commit-keys', 'branch-keys', 'message-path', 'branch-folder'],
        build: (): PushHistory => ({
          ...RIGHT_PUSH,
          ref: 'refs/heads/a/tck-12-x',
          commits: [
            {
              ...RIGHT_COMMIT,
              message: [
                { kind: 'text', text: 'fix' },
                { kind: 'text', text: ' ' },
                { kind: 'text', text: '/' },
                { kind: 'key', project: 'TCK', lower: true, number: '1' },
                { kind: 'text', text: '/' },
                { kind: 'key', project: 'TCK', lower: false, number: '7' },
              ],
            },
          ],
        }),
      },
      {
        name: 'a commit pushed before',
        enters: ['accepted-commits', 'pushed-before'],
        build: (): PushHistory => ({
          ...RIGHT_PUSH,
          commits: [
            { ...RIGHT_COMMIT, distinct: false, message: [{ kind: 'text', text: 'fix' }] },
            { ...RIGHT_COMMIT, message: [{ kind: 'text', text: 'a' }] },
          ],
        }),
      },
      {
        name: 'a branch of an unlisted project',
        enters: ['accepted-commits'],
        build: (): PushHistory => ({
          ...RIGHT_PUSH,
          ref: 'refs/heads/xyz-1-x',
          commits: [{ ...RIGHT_COMMIT, message: [{ kind: 'text', text: 'fix' }] }],
        }),
      },
      {
        name: 'distinct missing',
        enters: ['refused-field'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [{ ...RIGHT_COMMIT, distinct: undefined }] }),
      },
      { name: 'a new branch with no commits', enters: ['accepted-empty'], build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [] }) },
      {
        name: 'no username',
        enters: ['accepted-commits'],
        build: (): PushHistory => ({
          ...RIGHT_PUSH,
          projects: [],
          commits: [{ ...RIGHT_COMMIT, username: null, message: [{ kind: 'text', text: 'fix' }] }],
        }),
      },
      {
        name: 'a carriage return ends the title',
        enters: ['accepted-commits', 'multi-line'],
        build: (): PushHistory => ({
          ...RIGHT_PUSH,
          commits: [
            {
              ...RIGHT_COMMIT,
              message: [
                { kind: 'text', text: 'a' },
                { kind: 'text', text: '\r\n' },
                { kind: 'text', text: 'fix' },
              ],
            },
          ],
        }),
      },
      { name: 'a tag', enters: ['ignored-ref'], build: (): PushHistory => ({ ...RIGHT_PUSH, ref: 'refs/tags/v1', commitList: 'missing' }) },
      { name: 'an empty branch name', enters: ['ignored-ref'], build: (): PushHistory => ({ ...RIGHT_PUSH, ref: 'refs/heads/' }) },
      { name: 'a deleted branch', enters: ['ignored-deleted'], build: (): PushHistory => ({ ...RIGHT_PUSH, deleted: true, repository: 'null' }) },
      { name: 'deleted as text', enters: ['refused-field'], build: (): PushHistory => ({ ...RIGHT_PUSH, deleted: 'false' }) },
      {
        name: 'an empty username',
        enters: ['refused-field'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [{ ...RIGHT_COMMIT, username: '' }] }),
      },
      {
        name: 'an author as text',
        enters: ['refused-field'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [RIGHT_COMMIT, { ...RIGHT_COMMIT, author: 'string' }] }),
      },
      {
        name: 'no message',
        enters: ['refused-field'],
        build: (): PushHistory => ({ ...RIGHT_PUSH, commits: [{ ...RIGHT_COMMIT, message: 'missing' }] }),
      },
      { name: 'commits not a list', enters: ['refused-field'], build: (): PushHistory => ({ ...RIGHT_PUSH, commitList: 'object' }) },
      { name: 'an array', enters: ['not-an-object'], build: (): PushHistory => ({ ...RIGHT_PUSH, shape: 'array' }) },
    ],
  },
  model: (h) => pushModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: (h, observe) => run(observe, () => parsePushEvent(JSON.parse(pushText(h)), h.projects)),
  check: (_h, observations, expected): Verdict => differs('result', PUSH_LAW, sortedKeys(observed(observations, 'result')), expected.outcome) ?? pass,
  calibrations: [
    {
      name: 'the whole message kept',
      law: PUSH_LAW,
      history: { constructed: 'a commit with two keys' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            branch: 'tck-12-fix',
            commits: [
              { sha: SHA, message: 'fix TCK-1\n\ntck-12', url: 'https://github.com/a/b/commit/1', author: 'octocat', keys: ['TCK-1', 'TCK-12'] },
            ],
          },
        }),
    },
    {
      name: 'a message path kept',
      law: PUSH_LAW,
      history: { constructed: 'a path in the message, a folder in the branch' },
      corrupt: (trace) => withKeys(trace, ['TCK-1', 'TCK-12', 'TCK-7']),
    },
    {
      name: 'a branch folder dropped',
      law: PUSH_LAW,
      history: { constructed: 'a path in the message, a folder in the branch' },
      corrupt: (trace) => withKeys(trace, ['TCK-7']),
    },
    {
      name: 'keys from the title only',
      law: PUSH_LAW,
      history: { constructed: 'a commit with two keys' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            branch: 'tck-12-fix',
            commits: [{ sha: SHA, message: 'fix TCK-1', url: 'https://github.com/a/b/commit/1', author: 'octocat', keys: ['TCK-1'] }],
          },
        }),
    },
    {
      name: 'the branch ignored',
      law: PUSH_LAW,
      history: { constructed: 'a branch key on a new commit' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            branch: 'tck-12-fix',
            commits: [{ sha: SHA, message: 'fix', url: 'https://github.com/a/b/commit/1', author: 'octocat', keys: [] }],
          },
        }),
    },
    {
      name: 'branch keys on a commit pushed before',
      law: PUSH_LAW,
      history: { constructed: 'a commit pushed before' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            repo: 'Reuzehagel/Tack',
            repoId: 7701,
            branch: 'tck-12-fix',
            commits: [
              { sha: SHA, message: 'fix', url: 'https://github.com/a/b/commit/1', author: 'octocat', keys: ['TCK-12'] },
              { sha: SHA, message: 'a', url: 'https://github.com/a/b/commit/1', author: 'octocat', keys: ['TCK-12'] },
            ],
          },
        }),
    },
  ],
})

// Installations.

const INSTALLATION_ACTIONS = ['created', 'deleted', 'suspend', 'unsuspend', 'new_permissions_accepted']
const REPOSITORIES_ACTIONS = ['added', 'removed']
// A listed repository, or null where GitHub would put one.
type RepoItem = { shape: 'object' | 'null'; repoId: Json; fullName: Json; private: Json }
type InstallationHistory = {
  event: Json
  shape: 'object' | 'array' | 'null' | 'string'
  action: Json
  installation: 'object' | 'missing'
  installationId: Json
  account: 'object' | 'missing'
  login: Json
  accountType: Json
  addedList: 'array' | 'missing' | 'null'
  added: RepoItem[]
  removedList: 'array' | 'missing' | 'null'
  removed: RepoItem[]
}
const repoItem: fc.Arbitrary<RepoItem> = fc.record({
  shape: shapeOf<'object' | 'null'>('object', ['null']),
  repoId: field(id, wrongIds),
  fullName: field(fc.constantFrom('Reuzehagel/Tack', 'utilo/site'), ['', 3, null, undefined]),
  private: field(fc.boolean(), ['true', 0, null, undefined]),
})
const listShape = shapeOf<'array' | 'missing' | 'null'>('array', ['missing', 'null'])
const installationArbitrary: fc.Arbitrary<InstallationHistory> = fc.record({
  event: fc.oneof(
    { arbitrary: fc.constantFrom<Json>('installation', 'installation_repositories'), weight: 10 },
    { arbitrary: fc.constantFrom<Json>('push', 'Installation', ''), weight: 1 },
  ),
  shape: bodyShape,
  action: actionOf([...INSTALLATION_ACTIONS, ...REPOSITORIES_ACTIONS], ['renamed', 'Created']),
  installation: shapeOf<'object' | 'missing'>('object', ['missing']),
  installationId: field(id, wrongIds),
  account: shapeOf<'object' | 'missing'>('object', ['missing']),
  login: field(fc.constantFrom('Reuzehagel', 'utilo'), ['', 5, null, undefined]),
  accountType: field(fc.constantFrom('User', 'Organization'), ['', 5, null, undefined]),
  addedList: listShape,
  added: fc.array(repoItem, { maxLength: 2 }),
  removedList: listShape,
  removed: fc.array(repoItem, { maxLength: 2 }),
})
const repoJson = (repo: RepoItem): Json => (repo.shape === 'null' ? null : { id: repo.repoId, full_name: repo.fullName, private: repo.private })
function installationText(h: InstallationHistory) {
  const event: Record<string, Json> = { action: h.action }
  if (h.installation === 'object') {
    event.installation = { id: h.installationId, ...(h.account === 'object' && { account: { login: h.login, type: h.accountType } }) }
  }
  if (h.addedList !== 'missing') event.repositories_added = h.addedList === 'null' ? null : h.added.map(repoJson)
  if (h.removedList !== 'missing') event.repositories_removed = h.removedList === 'null' ? null : h.removed.map(repoJson)
  return asText(h.shape, event)
}
const repoRight = (repo: RepoItem) => repo.shape === 'object' && isId(repo.repoId) && isFilled(repo.fullName) && typeof repo.private === 'boolean'
const repoValue = (repo: RepoItem) => ({ id: repo.repoId, fullName: repo.fullName, private: repo.private })
function installationModel(h: InstallationHistory) {
  if (h.event !== 'installation' && h.event !== 'installation_repositories') return ignored('ignored-event')
  if (h.shape !== 'object') return refused('not-an-object')
  if (!isText(h.action)) return refused('no-action')
  const repositories = h.event === 'installation_repositories'
  if (!(repositories ? REPOSITORIES_ACTIONS : INSTALLATION_ACTIONS).includes(h.action)) return ignored('ignored-action')
  const right =
    h.installation === 'object' &&
    isId(h.installationId) &&
    h.account === 'object' &&
    isFilled(h.login) &&
    isFilled(h.accountType) &&
    (!repositories || (h.addedList === 'array' && h.removedList === 'array' && [...h.added, ...h.removed].every(repoRight)))
  if (!right) return refused('refused-field')
  return accepted(
    {
      event: h.event,
      action: h.action,
      installation: { id: h.installationId, account: h.login, accountType: h.accountType },
      added: repositories ? h.added.map(repoValue) : [],
      removed: repositories ? h.removed.map(repoValue) : [],
    },
    [repositories ? (h.added.length + h.removed.length ? 'accepted-repositories' : 'accepted-no-repositories') : 'accepted-installation'],
  )
}
const RIGHT_INSTALLATION: InstallationHistory = {
  event: 'installation_repositories',
  shape: 'object',
  action: 'added',
  installation: 'object',
  installationId: 55,
  account: 'object',
  login: 'Reuzehagel',
  accountType: 'User',
  addedList: 'array',
  added: [{ shape: 'object', repoId: 7701, fullName: 'Reuzehagel/Tack', private: true }],
  removedList: 'array',
  removed: [],
}

const INSTALLATION_LAW = 'installations'
oracleProperty({
  id: 'github/installations',
  owns: ['worker/github.ts#parseInstallationEvent'],
  law: {
    statement:
      "For every event name and body, parseInstallationEvent ignores (ok, null) an event other than installation and installation_repositories, refuses a non-object body or one without a string action, ignores an action outside its event's set (created, deleted, suspend, unsuspend and new_permissions_accepted; added and removed), and otherwise accepts exactly when installation.id is a positive integer, installation.account.login and type are non-empty strings and, for installation_repositories, repositories_added and repositories_removed are lists whose every repository has a positive integer id, a non-empty full_name and private true or false; it returns the event, action, installation and the repositories added and removed (none for installation), and never throws.",
    authority: `GitHub docs, installation and installation_repositories webhooks; ${DECISION}`,
    limits: 'Bodies are bounded mutations of one payload shape, with at most two repositories in each list. Duplicate JSON keys are not generated.',
  },
  histories: {
    arbitrary: installationArbitrary,
    runs: 200,
    fixedSeeds: [20261214],
    states: [
      'accepted-installation',
      'accepted-repositories',
      'accepted-no-repositories',
      'ignored-event',
      'ignored-action',
      'refused-field',
      'no-action',
      'not-an-object',
    ],
    constructed: [
      { name: 'a repository added', enters: ['accepted-repositories'], build: (): InstallationHistory => RIGHT_INSTALLATION },
      {
        name: 'removed',
        enters: ['accepted-repositories'],
        build: (): InstallationHistory => ({
          ...RIGHT_INSTALLATION,
          action: 'removed',
          added: [],
          removed: [{ shape: 'object', repoId: 9, fullName: 'utilo/site', private: false }],
        }),
      },
      { name: 'nothing changed', enters: ['accepted-no-repositories'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, added: [] }) },
      {
        name: 'installed on an organization',
        enters: ['accepted-installation'],
        build: (): InstallationHistory => ({
          ...RIGHT_INSTALLATION,
          event: 'installation',
          action: 'created',
          accountType: 'Organization',
          addedList: 'null',
        }),
      },
      {
        name: 'uninstalled',
        enters: ['accepted-installation'],
        build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, event: 'installation', action: 'deleted' }),
      },
      {
        name: 'added under installation',
        enters: ['ignored-action'],
        build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, event: 'installation' }),
      },
      { name: 'renamed', enters: ['ignored-action'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, action: 'renamed' }) },
      {
        name: 'another event',
        enters: ['ignored-event'],
        build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, event: 'push', shape: 'null' }),
      },
      {
        name: 'private as text',
        enters: ['refused-field'],
        build: (): InstallationHistory => ({
          ...RIGHT_INSTALLATION,
          added: [{ shape: 'object', repoId: 7701, fullName: 'Reuzehagel/Tack', private: 'true' }],
        }),
      },
      {
        name: 'an empty repository name',
        enters: ['refused-field'],
        build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, added: [{ shape: 'object', repoId: 7701, fullName: '', private: true }] }),
      },
      {
        name: 'a null repository',
        enters: ['refused-field'],
        build: (): InstallationHistory => ({
          ...RIGHT_INSTALLATION,
          removed: [{ shape: 'null', repoId: 9, fullName: 'utilo/site', private: false }],
        }),
      },
      { name: 'no removed list', enters: ['refused-field'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, removedList: 'missing' }) },
      { name: 'no account type', enters: ['refused-field'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, accountType: '' }) },
      { name: 'no action', enters: ['no-action'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, action: null }) },
      { name: 'a string body', enters: ['not-an-object'], build: (): InstallationHistory => ({ ...RIGHT_INSTALLATION, shape: 'string' }) },
    ],
  },
  model: (h) => installationModel(h),
  reached: (_h, _trace, expected) => expected.states,
  driver: (h, observe) => run(observe, () => parseInstallationEvent(String(h.event), JSON.parse(installationText(h)))),
  check: sameResult<InstallationHistory>(INSTALLATION_LAW),
  calibrations: [
    {
      name: 'added read under installation',
      law: INSTALLATION_LAW,
      history: { constructed: 'added under installation' },
      corrupt: (trace) =>
        withValue(trace, 'result', {
          ok: true,
          value: {
            event: 'installation',
            action: 'added',
            installation: { id: 55, account: 'Reuzehagel', accountType: 'User' },
            added: [{ id: 7701, fullName: 'Reuzehagel/Tack', private: true }],
            removed: [],
          },
        }),
    },
  ],
})
