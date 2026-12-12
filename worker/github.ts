import type { Parsed } from './issue-input'

// The pull_request actions Tack reads; GitHub sends many more (synchronize, labeled, …), which change nothing here.
const actions = ['opened', 'edited', 'reopened', 'closed'] as const
export type PullRequestState = 'open' | 'closed' | 'merged'
export type PullRequestEvent = {
  action: (typeof actions)[number]
  repo: string
  number: number
  title: string
  url: string
  state: PullRequestState
  author: string
  keys: string[]
}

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

// The issue keys of these projects that a text mentions, in capitals, each once.
function keysIn(text: string, projectKeys: string[]) {
  const keys = new Set<string>()
  for (const [, project, number] of text.matchAll(keyPattern)) {
    const key = project!.toUpperCase()
    if (projectKeys.includes(key)) keys.add(`${key}-${number}`)
  }
  return [...keys]
}

// A JSON array passes too, and is refused all the same: it has none of the named fields.
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isText = (value: unknown): value is string => typeof value === 'string'
const refused = { ok: false, error: 'Not a pull request event Tack can read' } as const

// A signed pull_request delivery: null for an action Tack ignores, else the pull request and the keys its title, body
// and branch name mention.
export function parsePullRequestEvent(body: unknown, projectKeys: string[]): Parsed<PullRequestEvent | null> {
  if (!isObject(body) || !isText(body.action)) return refused
  const action = actions.find((one) => one === body.action)
  if (!action) return { ok: true, value: null }
  const { pull_request: pr, repository } = body
  if (!isObject(pr) || !isObject(pr.user) || !isObject(pr.head) || !isObject(repository)) return refused
  const { number, title, body: text, html_url: url, state } = pr
  const { login } = pr.user
  const { ref } = pr.head
  const { full_name: repo } = repository
  if (
    !Number.isInteger(number) ||
    (number as number) < 1 ||
    !isText(title) ||
    !(isText(text) || text === null) ||
    !isText(url) ||
    !url.startsWith('https://') ||
    (state !== 'open' && state !== 'closed') ||
    !isText(login) ||
    !login ||
    !isText(ref) ||
    !isText(repo) ||
    !repo
  ) {
    return refused
  }
  return {
    ok: true,
    value: {
      action,
      repo,
      number: number as number,
      title,
      url,
      state: pr.merged === true ? 'merged' : state,
      author: login,
      // One text: a newline touches no key, so a key can't run from one part into the next.
      keys: keysIn([title, text ?? '', ref].join('\n'), projectKeys),
    },
  }
}
