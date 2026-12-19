import type { Parsed } from './issue-input'

// X-Hub-Signature-256: "sha256=" and the lowercase hex HMAC-SHA256 of the exact body under the webhook's secret.
// crypto.subtle.verify compares in constant time. No secret, nothing passes.
export async function verifySignature(secret: string, body: Uint8Array, header: string | null): Promise<boolean> {
  const hex = header?.match(/^sha256=([0-9a-f]{64})$/)?.[1]
  if (!secret || !hex) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify(
    'HMAC',
    key,
    Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16)),
    body,
  )
}

// A project key, a hyphen and a number with no leading zero, with no letter or digit touching either end. Only ASCII
// letters, matched without the i flag: under it, the Kelvin sign would read as a K.
const keyPattern = /(?<![\p{L}\p{N}])([A-Za-z][A-Za-z0-9]{1,4})-([1-9][0-9]*)(?![\p{L}\p{N}])/gu

// The issue keys of these projects that a text and a branch name mention, in capitals, each once. In the text, a key
// right after `/` counts only in capitals: `/issues/tck-1` is a path. Branch names are lowercase (`nick/tck-4-x`).
export function keysIn(text: string, projectKeys: string[], branch = '') {
  const keys = new Set<string>()
  for (const [part, isBranch] of [
    [text, false],
    [branch, true],
  ] as const) {
    for (const match of part.matchAll(keyPattern)) {
      const [, project, number] = match
      const key = project!.toUpperCase()
      if (!isBranch && part[match.index - 1] === '/' && project !== key) continue
      if (projectKeys.includes(key)) keys.add(`${key}-${number}`)
    }
  }
  return [...keys]
}

// A closing word ("Fixes", "closes:"), spaces or tabs, then keys joined by commas or "and": the keys a description
// says the pull request is for. Letters are ASCII and matched without the i flag: under it, ſ would read as s.
const closingWords = new Set([
  'close',
  'closes',
  'closed',
  'fix',
  'fixes',
  'fixed',
  'resolve',
  'resolves',
  'resolved',
  'complete',
  'completes',
  'completed',
])
const join = String.raw`[ \t]*(?:,[ \t]*(?:[Aa][Nn][Dd][ \t]+)?|[Aa][Nn][Dd][ \t]+)`
const closing = new RegExp(String.raw`(?<![\p{L}\p{N}])([A-Za-z]+):?[ \t]+((?:${keyPattern.source})(?:${join}(?:${keyPattern.source}))*)`, 'gu')

// The keys a description closes: each list after a closing word, up to its first key of another project.
function closedIn(text: string, projectKeys: string[]) {
  const keys: string[] = []
  for (const [, word, list] of text.matchAll(closing)) {
    if (!closingWords.has(word!.toLowerCase())) continue
    for (const [, project, number] of list!.matchAll(keyPattern)) {
      const key = project!.toUpperCase()
      if (!projectKeys.includes(key)) break
      keys.push(`${key}-${number}`)
    }
  }
  return keys
}

// A JSON array passes too, and is refused all the same: it has none of the named fields.
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const isFilled = (value: unknown): value is string => isText(value) && value !== ''
// GitHub's ids and numbers: positive integers.
const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1
// A commit: 40 lowercase hex digits (SHA-1), or 64 in a SHA-256 repository.
const isSha = (value: unknown): value is string => isText(value) && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)
const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T)
// A check's link and times are extras: one that isn't an https link or a UTC time reads as none, never refusing.
const linkOf = (value: unknown) => (isText(value) && value.startsWith('https://') ? value : null)
const timeOf = (value: unknown) => (isText(value) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) ? value : null)

// The repository every event names, or undefined when it isn't one.
function repositoryOf(value: unknown) {
  if (!isObject(value) || !isFilled(value.full_name) || !isId(value.id)) return undefined
  return { repo: value.full_name, repoId: value.id }
}

const refused = { ok: false, error: 'Not a pull request event Tack can read' } as const
const unread = { ok: false, error: 'Not an event Tack can read' } as const
const ignore = { ok: true, value: null } as const

// The pull_request actions Tack reads: the four that change what a PR says, plus the moves between draft and review
// and a new head commit, which the status automation and the checks follow. GitHub sends more (labeled, …).
const actions = ['opened', 'edited', 'reopened', 'closed', 'ready_for_review', 'converted_to_draft', 'review_requested', 'synchronize'] as const
export type PullRequestState = 'open' | 'closed' | 'merged'
export type PullRequestEvent = {
  action: (typeof actions)[number]
  repo: string
  number: number
  title: string
  url: string
  state: PullRequestState
  draft: boolean
  headSha: string
  author: string
  authorId: number
  repoId: number
  keys: string[]
  // The keys it moves, out of keys: those in the title or branch name, or after a closing word in the body.
  moves: string[]
}

// A signed pull_request delivery: null for an action Tack ignores, else the pull request, the keys its title, body
// and branch name mention, and those it moves.
export function parsePullRequestEvent(body: unknown, projectKeys: string[]): Parsed<PullRequestEvent | null> {
  if (!isObject(body) || !isText(body.action)) return refused
  const action = actions.find((one) => one === body.action)
  if (!action) return ignore
  const { pull_request: pr } = body
  const repository = repositoryOf(body.repository)
  if (!isObject(pr) || !isObject(pr.user) || !isObject(pr.head) || !repository) return refused
  const { number, title, body: text, html_url: url, state, draft } = pr
  const { login, id: authorId } = pr.user
  const { ref, sha } = pr.head
  if (
    !isId(number) ||
    !isText(title) ||
    !(isText(text) || text === null) ||
    !isText(url) ||
    !url.startsWith('https://') ||
    (state !== 'open' && state !== 'closed') ||
    typeof draft !== 'boolean' ||
    !isFilled(login) ||
    !isId(authorId) ||
    !isText(ref) ||
    !isSha(sha)
  ) {
    return refused
  }
  // One text: a newline touches no key, so a key can't run from the title into the body.
  const keys = keysIn(`${title}\n${text ?? ''}`, projectKeys, ref)
  const moving = new Set([...keysIn(title, projectKeys, ref), ...closedIn(text ?? '', projectKeys)])
  return {
    ok: true,
    value: {
      action,
      repo: repository.repo,
      number,
      title,
      url,
      state: pr.merged === true ? 'merged' : state,
      draft,
      headSha: sha,
      author: login,
      authorId,
      repoId: repository.repoId,
      keys,
      moves: keys.filter((key) => moving.has(key)),
    },
  }
}

const reviewActions = ['submitted', 'edited', 'dismissed'] as const
const reviewStates = ['approved', 'changes_requested', 'commented'] as const
export type ReviewEvent = {
  action: (typeof reviewActions)[number]
  repo: string
  repoId: number
  number: number
  reviewer: string
  reviewerId: number
  bot: boolean
  state: (typeof reviewStates)[number] | 'dismissed'
}

// A pull_request_review delivery: who reviewed which pull request, and how. A dismissal undoes the review, whatever it
// said, so its state is dismissed. The reviewer is a bot only when GitHub's user type says exactly Bot; anything else
// reads as a person rather than refusing the review.
export function parseReviewEvent(body: unknown): Parsed<ReviewEvent | null> {
  if (!isObject(body) || !isText(body.action)) return unread
  const action = reviewActions.find((one) => one === body.action)
  if (!action) return ignore
  const { pull_request: pr, review } = body
  const repository = repositoryOf(body.repository)
  if (!isObject(pr) || !isId(pr.number) || !isObject(review) || !isObject(review.user) || !repository) return unread
  const { login, id, type } = review.user
  if (!isFilled(login) || !isId(id)) return unread
  if (action !== 'dismissed' && !oneOf(reviewStates, review.state)) return unread
  const state = action === 'dismissed' ? 'dismissed' : (review.state as ReviewEvent['state'])
  return { ok: true, value: { action, ...repository, number: pr.number, reviewer: login, reviewerId: id, bot: type === 'Bot', state } }
}

const checkActions = ['created', 'completed', 'rerequested'] as const
const checkStatuses = ['queued', 'in_progress', 'completed', 'waiting', 'requested', 'pending'] as const
const conclusions = ['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required', 'stale', 'startup_failure'] as const
export type CheckRunEvent = {
  action: (typeof checkActions)[number]
  repo: string
  repoId: number
  id: number
  headSha: string
  name: string
  status: (typeof checkStatuses)[number]
  conclusion: (typeof conclusions)[number] | null
  url: string | null
  startedAt: string | null
  completedAt: string | null
}

// A check_run delivery: one CI job on a commit. Its conclusion is null until it completes; its link to the run on
// GitHub and its start and finish times are null when GitHub sent none it can use.
export function parseCheckRunEvent(body: unknown): Parsed<CheckRunEvent | null> {
  if (!isObject(body) || !isText(body.action)) return unread
  const action = checkActions.find((one) => one === body.action)
  if (!action) return ignore
  const { check_run: run } = body
  const repository = repositoryOf(body.repository)
  if (!isObject(run) || !repository) return unread
  const { id, head_sha: headSha, name, status, conclusion } = run
  if (!isId(id) || !isSha(headSha) || !isFilled(name) || !oneOf(checkStatuses, status)) return unread
  if (status === 'completed' ? !oneOf(conclusions, conclusion) : conclusion !== null) return unread
  return {
    ok: true,
    value: {
      action,
      ...repository,
      id,
      headSha,
      name,
      status,
      conclusion: conclusion as CheckRunEvent['conclusion'],
      url: linkOf(run.html_url),
      startedAt: timeOf(run.started_at),
      completedAt: timeOf(run.completed_at),
    },
  }
}

const statusStates = ['pending', 'success', 'failure', 'error'] as const
export type StatusEvent = { repo: string; repoId: number; sha: string; context: string; state: (typeof statusStates)[number]; url: string | null }

// A status delivery: a commit status, which CI that doesn't use check runs reports, with its link when it has one.
export function parseStatusEvent(body: unknown): Parsed<StatusEvent> {
  if (!isObject(body)) return unread
  const { sha, context, state } = body
  const repository = repositoryOf(body.repository)
  if (!isSha(sha) || !isFilled(context) || !oneOf(statusStates, state) || !repository) return unread
  return { ok: true, value: { ...repository, sha, context, state, url: linkOf(body.target_url) } }
}

export type PushCommit = { sha: string; message: string; url: string; author: string | null; keys: string[] }
export type PushEvent = { repo: string; repoId: number; branch: string; commits: PushCommit[] }
const BRANCH = 'refs/heads/'

// A push delivery to a branch that still exists: its commits, each with its title (the message's first line), its
// author's GitHub name when GitHub knows it, and the issue keys its whole message mentions plus, for a commit new to the
// repository (distinct), those its branch name mentions: a merge from main lists main's commits, pushed before. A tag,
// another ref or a deleted branch is ignored.
export function parsePushEvent(body: unknown, projectKeys: string[]): Parsed<PushEvent | null> {
  if (!isObject(body) || !isText(body.ref) || typeof body.deleted !== 'boolean') return unread
  const { ref } = body
  if (body.deleted || !ref.startsWith(BRANCH) || ref.length === BRANCH.length) return ignore
  const repository = repositoryOf(body.repository)
  if (!Array.isArray(body.commits) || !repository) return unread
  const branch = ref.slice(BRANCH.length)
  const commits: PushCommit[] = []
  for (const commit of body.commits as unknown[]) {
    if (!isObject(commit) || !isObject(commit.author)) return unread
    const { id: sha, message, url, distinct } = commit
    const { username } = commit.author
    if (!isSha(sha) || !isText(message) || !isText(url) || !url.startsWith('https://') || typeof distinct !== 'boolean') return unread
    if (!(username === undefined || username === null || isFilled(username))) return unread
    const keys = keysIn(message, projectKeys, distinct ? branch : '')
    commits.push({ sha, message: message.split(/[\n\r]/)[0]!, url, author: username ?? null, keys })
  }
  return { ok: true, value: { ...repository, branch, commits } }
}

const installationActions = {
  installation: ['created', 'deleted', 'suspend', 'unsuspend', 'new_permissions_accepted'],
  installation_repositories: ['added', 'removed'],
} as const
export type InstallationRepo = { id: number; fullName: string; private: boolean }
export type InstallationEvent = {
  event: keyof typeof installationActions
  action: string
  installation: { id: number; account: string; accountType: string }
  added: InstallationRepo[]
  removed: InstallationRepo[]
}

// The repositories an installation_repositories delivery lists, or undefined when one isn't a repository.
function reposOf(value: unknown): InstallationRepo[] | undefined {
  if (!Array.isArray(value)) return undefined
  const repos: InstallationRepo[] = []
  for (const repo of value as unknown[]) {
    if (!isObject(repo) || !isId(repo.id) || !isFilled(repo.full_name) || typeof repo.private !== 'boolean') return undefined
    repos.push({ id: repo.id, fullName: repo.full_name, private: repo.private })
  }
  return repos
}

// An installation or installation_repositories delivery: the app installed, removed, suspended or given new
// permissions somewhere, or repositories added to or removed from an installation.
export function parseInstallationEvent(event: string, body: unknown): Parsed<InstallationEvent | null> {
  if (event !== 'installation' && event !== 'installation_repositories') return ignore
  if (!isObject(body) || !isText(body.action)) return unread
  const { action, installation } = body
  if (!oneOf(installationActions[event], action)) return ignore
  if (!isObject(installation) || !isId(installation.id) || !isObject(installation.account)) return unread
  const { login, type } = installation.account
  if (!isFilled(login) || !isFilled(type)) return unread
  const repositories = event === 'installation_repositories'
  const added = repositories ? reposOf(body.repositories_added) : []
  const removed = repositories ? reposOf(body.repositories_removed) : []
  if (!added || !removed) return unread
  return { ok: true, value: { event, action, installation: { id: installation.id, account: login, accountType: type }, added, removed } }
}
