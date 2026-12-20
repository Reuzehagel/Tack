// Tack's own GitHub App (migration 0027): the manifest that creates it, the JWT that signs in as it, the installation
// tokens it reads repositories with, and a person's sign-in that links their GitHub account. The webhook's parsers are
// in github.ts; the routes in github-routes.ts.

export type GitHubApp = {
  appId: number
  slug: string
  htmlUrl: string
  owner: string
  clientId: string
  clientSecret: string
  webhookSecret: string
  privateKey: string
  autoStatus: number
}

export const appColumns =
  'app_id AS appId, slug, html_url AS htmlUrl, owner, client_id AS clientId, client_secret AS clientSecret, webhook_secret AS webhookSecret, private_key AS privateKey, auto_status AS autoStatus'

export const getApp = (db: D1Database) => db.prepare(`SELECT ${appColumns} FROM github_app WHERE id = 1`).first<GitHubApp>()

// Tack shows pull requests, their reviews and checks, and commits; it writes only to squash-merge a pull request from
// the issue page (TCK-63), which needs pull requests and contents.
const permissions = { metadata: 'read', contents: 'write', pull_requests: 'write', checks: 'read', statuses: 'read' }
const events = ['pull_request', 'pull_request_review', 'check_run', 'status', 'push']

// GitHub's app manifest (docs.github.com, "Registering a GitHub App from a manifest"). The name must be unique on
// GitHub; its page lets the person change it before creating the app.
export function manifest(origin: string) {
  const host = new URL(origin).host
  return {
    name: `Tack ${host}`.slice(0, 34),
    url: origin,
    hook_attributes: { url: `${origin}/api/github/webhook`, active: true },
    redirect_url: `${origin}/api/github/app/created`,
    callback_urls: [`${origin}/api/github/user/callback`],
    setup_url: `${origin}/api/github/installed`,
    setup_on_update: true,
    public: false,
    default_permissions: permissions,
    default_events: events,
  }
}

// The address GitHub sends people back to: https behind a proxy that says so (self-hosted), as Cloudflare's own is.
export function publicOrigin(request: Request) {
  const url = new URL(request.url)
  return request.headers.get('x-forwarded-proto') === 'https' ? `https://${url.host}` : url.origin
}

// DER length: one byte under 128, else 0x80 + the count of length bytes, then the bytes.
function derLength(length: number) {
  if (length < 0x80) return [length]
  const bytes: number[] = []
  for (let rest = length; rest > 0; rest >>= 8) bytes.unshift(rest & 0xff)
  return [0x80 | bytes.length, ...bytes]
}

const der = (tag: number, content: number[]) => [tag, ...derLength(content.length), ...content]

// rsaEncryption's AlgorithmIdentifier: OID 1.2.840.113549.1.1.1, then NULL.
const rsaAlgorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]

// GitHub's key is PKCS#1 ("BEGIN RSA PRIVATE KEY"); WebCrypto imports only PKCS#8, which wraps it with its algorithm.
export function pkcs8(pem: string): Uint8Array<ArrayBuffer> {
  const body = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')), (char) => char.charCodeAt(0))
  if (!pem.includes('BEGIN RSA PRIVATE KEY')) return body
  return new Uint8Array(der(0x30, [0x02, 0x01, 0x00, ...rsaAlgorithm, ...der(0x04, [...body])]))
}

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
const encodeJson = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)))

// Signs in as the app itself: an RS256 JWT, issued a minute early against clock drift, good for at most 10 minutes.
export async function appJwt(app: Pick<GitHubApp, 'clientId' | 'privateKey'>, now = Date.now()) {
  const seconds = Math.floor(now / 1000)
  const unsigned = `${encodeJson({ alg: 'RS256', typ: 'JWT' })}.${encodeJson({ iat: seconds - 60, exp: seconds + 540, iss: app.clientId })}`
  const key = await crypto.subtle.importKey('pkcs8', pkcs8(app.privateKey), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`
}

// A failure GitHub explained, in words fit to show the person.
export class GitHubError extends Error {}

// One call to GitHub's REST API, or `api` in its place (`pnpm fake-github serve` locally). GitHub refuses requests
// without a User-Agent.
export async function github<T>(
  path: string,
  { token, method = 'GET', body, api = 'https://api.github.com' }: { token?: string; method?: string; body?: unknown; api?: string } = {},
) {
  const response = await fetch(`${api}${path}`, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'Tack',
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const answer = (await response.json().catch(() => null)) as { message?: unknown } | null
  if (!response.ok) throw new GitHubError(typeof answer?.message === 'string' ? answer.message : `GitHub answered ${response.status}`)
  return answer as T
}

// shortcut: a new installation token for every operation (they last an hour); cache one per installation if syncs
// or backfills start hitting GitHub's limit of 5,000 requests an hour.
export const installationToken = async (app: GitHubApp, installationId: number, api?: string) =>
  (await github<{ token: string }>(`/app/installations/${installationId}/access_tokens`, { token: await appJwt(app), method: 'POST', api })).token

// Squash-merges a pull request as the app, only if its head is still `sha`, the commit Tack showed, so a push since
// is never merged unseen. GitHub's branch protection still applies; its merged delivery then closes the issues.
export async function mergePullRequest(app: GitHubApp, installationId: number, repo: string, number: number, sha: string, api?: string) {
  const token = await installationToken(app, installationId, api)
  try {
    await github(`/repos/${repo}/pulls/${number}/merge`, { token, method: 'PUT', body: { merge_method: 'squash', sha }, api })
  } catch (error) {
    // An app made before TCK-63 asked only to read, until its owner accepts the new permissions on GitHub.
    if (error instanceof GitHubError && error.message === 'Resource not accessible by integration') {
      throw new GitHubError(`Tack's GitHub App may not merge in ${repo} yet: accept its new permissions on GitHub`)
    }
    throw error
  }
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''
const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

// What GitHub hands back once the app is made (POST /app-manifests/{code}/conversions, no sign-in: the one-hour code is
// the proof). Every field Tack keeps must be there.
export async function convertManifest(code: string) {
  const made = await github<Record<string, unknown>>(`/app-manifests/${encodeURIComponent(code)}/conversions`, { method: 'POST' })
  const owner = (made.owner as { login?: unknown } | null)?.login
  const { id, slug, html_url: htmlUrl, client_id: clientId, client_secret: clientSecret, webhook_secret: webhookSecret, pem } = made
  if (!isId(id) || ![slug, htmlUrl, clientId, clientSecret, webhookSecret, pem, owner].every(isText)) {
    throw new GitHubError("GitHub's answer was missing part of the app")
  }
  return { appId: id, slug, htmlUrl, owner, clientId, clientSecret, webhookSecret, privateKey: pem } as Omit<GitHubApp, 'autoStatus'>
}

export type Installation = { id: number; account: string; accountType: string }
export type Repo = { id: number; fullName: string; private: boolean }

// Every installation of the app, as the app sees them: one that's gone isn't listed.
export async function listInstallations(app: GitHubApp): Promise<Installation[]> {
  const jwt = await appJwt(app)
  const found: Installation[] = []
  for (let page = 1; ; page++) {
    const batch = await github<{ id?: unknown; account?: { login?: unknown; type?: unknown } }[]>(`/app/installations?per_page=100&page=${page}`, {
      token: jwt,
    })
    for (const one of batch) {
      if (isId(one.id) && isText(one.account?.login)) {
        found.push({ id: one.id, account: one.account.login, accountType: isText(one.account.type) ? one.account.type : 'User' })
      }
    }
    if (batch.length < 100) return found
  }
}

// The repositories one installation can see.
export async function listRepos(app: GitHubApp, installationId: number): Promise<Repo[]> {
  const token = await installationToken(app, installationId)
  const found: Repo[] = []
  for (let page = 1; ; page++) {
    const batch = await github<{ repositories?: { id?: unknown; full_name?: unknown; private?: unknown }[] }>(
      `/installation/repositories?per_page=100&page=${page}`,
      { token },
    )
    const repositories = batch.repositories ?? []
    for (const repo of repositories) {
      if (isId(repo.id) && isText(repo.full_name)) found.push({ id: repo.id, fullName: repo.full_name, private: repo.private === true })
    }
    if (repositories.length < 100) return found
  }
}

// Replaces the stored installations and repositories with GitHub's lists. A repository keeps its project link while
// the app can still see it; one it can't see any more goes, with its link.
export async function syncInstallations(db: D1Database, app: GitHubApp) {
  const installations = await listInstallations(app)
  const repos = await Promise.all(installations.map(async (one) => ({ installation: one, repos: await listRepos(app, one.id) })))
  const ids = JSON.stringify(installations.map((one) => one.id))
  const repoIds = JSON.stringify(repos.flatMap((one) => one.repos.map((repo) => repo.id)))
  await db.batch([
    db.prepare('DELETE FROM github_installations WHERE id NOT IN (SELECT value FROM json_each(?))').bind(ids),
    db.prepare('DELETE FROM github_repos WHERE id NOT IN (SELECT value FROM json_each(?))').bind(repoIds),
    ...installations.map((one) =>
      db
        .prepare(
          'INSERT INTO github_installations (id, account, account_type) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET account = excluded.account, account_type = excluded.account_type',
        )
        .bind(one.id, one.account, one.accountType),
    ),
    ...repos.flatMap(({ installation, repos: list }) =>
      list.map((repo) =>
        db
          .prepare(
            `INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET installation_id = excluded.installation_id, full_name = excluded.full_name, private = excluded.private`,
          )
          .bind(repo.id, installation.id, repo.fullName, Number(repo.private)),
      ),
    ),
  ])
}

// A person's sign-in through the app (OAuth's web flow): the code from GitHub's page for their user token, then who they
// are. The token isn't kept.
export async function githubUser(app: GitHubApp, code: string, redirectUri: string) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'Tack' },
    body: JSON.stringify({ client_id: app.clientId, client_secret: app.clientSecret, code, redirect_uri: redirectUri }),
  })
  const answer = (await response.json().catch(() => null)) as { access_token?: unknown; error_description?: unknown } | null
  if (!isText(answer?.access_token)) {
    throw new GitHubError(isText(answer?.error_description) ? answer.error_description : "GitHub didn't sign you in")
  }
  const user = await github<{ id?: unknown; login?: unknown }>('/user', { token: answer.access_token })
  if (!isId(user.id) || !isText(user.login)) throw new GitHubError("GitHub's answer was missing your account")
  return { id: user.id, login: user.login }
}
