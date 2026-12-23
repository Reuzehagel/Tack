// Settings → GitHub and Preferences → Connections: creating Tack's GitHub App, installing it, bringing in a
// repository's past pull requests and linking a person's GitHub account. The webhook itself is in github-webhook.ts.
import { STATE_COOKIE, createState, readCookie, stateCookie, verifyState } from '../auth'
import { parsePullRequestEvent } from '../github'
import {
  type GitHubApp,
  GitHubError,
  convertManifest,
  getApp,
  github,
  githubUser,
  installationToken,
  manifest,
  syncInstallations,
} from '../github-app'
import { projectKeys, settleRepo, storePullRequest, timeAt } from '../github-webhook'
import { problemCookie, publicOrigin } from '../links'
import { type OpenRoute, type Route, error, readJson } from './table'

const settings = '/settings/github'

// Back to a page of the app, saying what went wrong in `error` when something did. The cookie holds the same text, for
// the app to show only what came from here (src/data/session.ts): anyone can write a link with an `error` in it.
const back = (to: string, problem?: string) => {
  const url = new URL(to, 'https://tack.invalid')
  const headers = new Headers()
  if (problem) {
    url.searchParams.set('error', problem)
    headers.set('set-cookie', `${problemCookie}=${encodeURIComponent(problem)}; Path=/; Secure; SameSite=Strict; Max-Age=60`)
  }
  headers.set('location', url.pathname + url.search)
  return new Response(null, { status: 302, headers })
}

const problemOf = (cause: unknown) => {
  if (cause instanceof GitHubError) return cause.message
  console.error('GitHub', cause)
  return 'Something went wrong talking to GitHub. Try again.'
}

// GitHub's account and organization names: letters, digits and single hyphens, at most 39.
const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

async function status(db: D1Database, userId: string) {
  const app = await getApp(db)
  const [installations, repos, me] = await Promise.all([
    db.prepare('SELECT id, account, account_type AS accountType FROM github_installations ORDER BY account COLLATE NOCASE').all(),
    db
      .prepare('SELECT id, full_name AS fullName, private FROM github_repos ORDER BY full_name COLLATE NOCASE')
      .all<{ id: number; fullName: string; private: number }>(),
    db.prepare('SELECT github_login AS githubLogin FROM users WHERE id = ?').bind(userId).first<{ githubLogin: string | null }>(),
  ])
  return {
    app: app && {
      slug: app.slug,
      htmlUrl: app.htmlUrl,
      owner: app.owner,
      autoStatus: app.autoStatus === 1,
      installUrl: `${app.htmlUrl}/installations/new`,
    },
    installations: installations.results,
    repos: repos.results.map((repo) => ({ ...repo, private: repo.private === 1 })),
    githubLogin: me?.githubLogin ?? null,
  }
}

// The three places GitHub sends a browser back to. That navigation comes from github.com, so it carries no session
// cookie (SameSite=Strict): a signed state says who started it, or, after an install, the app's own sign-in asks
// GitHub which installations are real.
export const githubCallbacks: OpenRoute[] = [
  [
    'GET',
    '/api/github/app/created',
    async ({ request, env, db }) => {
      const params = new URL(request.url).searchParams
      if (!(await verifyState(params.get('state'), 'app', env.SESSION_SECRET))) return back(settings, 'That link expired. Start again.')
      if (await getApp(db)) return back(settings, 'Tack is already connected to a GitHub App')
      try {
        const app = await convertManifest(params.get('code') ?? '')
        await db
          .prepare(
            `INSERT INTO github_app (id, app_id, slug, html_url, owner, client_id, client_secret, webhook_secret, private_key)
             VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
          )
          .bind(app.appId, app.slug, app.htmlUrl, app.owner, app.clientId, app.clientSecret, app.webhookSecret, app.privateKey)
          .run()
        return back(settings)
      } catch (cause) {
        return back(settings, problemOf(cause))
      }
    },
  ],

  [
    'GET',
    '/api/github/installed',
    async ({ db }) => {
      const app = await getApp(db)
      if (!app) return back(settings, 'Connect GitHub first')
      try {
        await syncInstallations(db, app)
        return back(settings)
      } catch (cause) {
        return back(settings, problemOf(cause))
      }
    },
  ],

  [
    'GET',
    '/api/github/user/callback',
    async ({ request, env, db }) => {
      const params = new URL(request.url).searchParams
      const page = '/issues?preferences=connections'
      const state = params.get('state')
      const userId = readCookie(request, STATE_COOKIE) === state && (await verifyState(state, 'user', env.SESSION_SECRET))
      const app = await getApp(db)
      if (!userId || !app) return back(page, 'That link expired. Start again.')
      try {
        const account = await githubUser(app, params.get('code') ?? '', `${publicOrigin(request)}/api/github/user/callback`)
        const taken = await db.prepare('SELECT 1 FROM users WHERE github_id = ? AND id <> ?').bind(account.id, userId).first()
        if (taken) return back(page, `${account.login} is linked to another Tack account`)
        await db.prepare('UPDATE users SET github_id = ?, github_login = ? WHERE id = ?').bind(account.id, account.login, userId).run()
        return back(page)
      } catch (cause) {
        return back(page, problemOf(cause))
      }
    },
  ],
]

// A repository's 100 most recently updated pull requests, open or closed, stored as a webhook delivery would store
// them, without recording activity or moving issues: they happened before now. GitHub's list says merged_at where a
// delivery says merged. Answers how many it read.
async function backfill(db: D1Database, app: GitHubApp, repo: { id: number; fullName: string; installationId: number }) {
  const token = await installationToken(app, repo.installationId)
  const pulls = await github<Record<string, unknown>[]>(`/repos/${repo.fullName}/pulls?state=all&sort=updated&direction=desc&per_page=100`, { token })
  const keys = await projectKeys(db)
  await settleRepo(db, repo.fullName, repo.id, null)
  let count = 0
  for (const pr of pulls) {
    const parsed = parsePullRequestEvent(
      {
        action: 'opened',
        pull_request: { ...pr, merged: pr.merged_at !== null && pr.merged_at !== undefined },
        repository: { full_name: repo.fullName, id: repo.id },
      },
      keys,
    )
    if (parsed.ok && parsed.value) {
      await storePullRequest(db, parsed.value, { record: false, autoStatus: false, changedAt: timeAt(pr, 'updated_at') })
      count++
    }
  }
  return count
}

// Who may call these: restricted in table.ts.
export const githubRoutes: Route[] = [
  ['GET', '/api/github', async ({ db, user }) => Response.json(await status(db, user.id))],

  // What the app's page posts to GitHub to make the app: GitHub's own page then shows it, to name and create.
  [
    'POST',
    '/api/github/manifest',
    async ({ request, env, db, user }) => {
      if (await getApp(db)) return error(409, 'Tack is already connected to a GitHub App')
      const organization = ((await readJson(request)) as { organization?: unknown } | undefined)?.organization ?? ''
      if (typeof organization !== 'string' || (organization !== '' && !loginPattern.test(organization))) {
        return error(400, "That isn't a GitHub organization name")
      }
      const state = await createState('app', user.id, env.SESSION_SECRET)
      const base = organization ? `https://github.com/organizations/${organization}/settings/apps/new` : 'https://github.com/settings/apps/new'
      return Response.json({ action: `${base}?state=${encodeURIComponent(state)}`, manifest: JSON.stringify(manifest(publicOrigin(request))) })
    },
  ],

  [
    'PATCH',
    '/api/github',
    async ({ request, db, user }) => {
      const autoStatus = ((await readJson(request)) as { autoStatus?: unknown } | undefined)?.autoStatus
      if (typeof autoStatus !== 'boolean') return error(400, 'autoStatus must be true or false')
      const changed = await db.prepare('UPDATE github_app SET auto_status = ? WHERE id = 1').bind(Number(autoStatus)).run()
      if (!changed.meta.changes) return error(409, 'Connect GitHub first')
      return Response.json(await status(db, user.id))
    },
  ],

  // Forgets the app, its installations and their repositories. Pull requests already stored stay on their
  // issues. The app itself stays on GitHub until someone deletes it there.
  [
    'DELETE',
    '/api/github',
    async ({ db }) => {
      await db.batch([db.prepare('DELETE FROM github_repos'), db.prepare('DELETE FROM github_installations'), db.prepare('DELETE FROM github_app')])
      return new Response(null, { status: 204 })
    },
  ],

  [
    'POST',
    '/api/github/sync',
    async ({ db, user }) => {
      const app = await getApp(db)
      if (!app) return error(409, 'Connect GitHub first')
      try {
        await syncInstallations(db, app)
      } catch (cause) {
        return error(502, problemOf(cause))
      }
      return Response.json(await status(db, user.id))
    },
  ],

  // Where to send the browser to link the signed-in person's GitHub account.
  [
    'POST',
    '/api/github/user',
    async ({ request, env, db, user }) => {
      const app = await getApp(db)
      if (!app) return error(409, "GitHub isn't connected to Tack yet: Settings → GitHub does that")
      const url = new URL('https://github.com/login/oauth/authorize')
      url.searchParams.set('client_id', app.clientId)
      url.searchParams.set('redirect_uri', `${publicOrigin(request)}/api/github/user/callback`)
      const state = await createState('user', user.id, env.SESSION_SECRET)
      url.searchParams.set('state', state)
      return Response.json({ url: url.href }, { headers: { 'set-cookie': stateCookie(state) } })
    },
  ],

  [
    'DELETE',
    '/api/github/user',
    async ({ db, user }) => {
      await db.prepare('UPDATE users SET github_id = NULL, github_login = NULL WHERE id = ?').bind(user.id).run()
      return new Response(null, { status: 204 })
    },
  ],

  [
    'POST',
    /^\/api\/github\/repos\/(\d+)\/pull-requests$/,
    async ({ db, params }) => {
      const app = await getApp(db)
      if (!app) return error(409, 'Connect GitHub first')
      const repo = await db
        .prepare('SELECT id, full_name AS fullName, installation_id AS installationId FROM github_repos WHERE id = ?')
        .bind(Number(params[0]))
        .first<{ id: number; fullName: string; installationId: number }>()
      if (!repo) return error(404, "Tack's GitHub App can't see that repository")
      try {
        return Response.json({ count: await backfill(db, app, repo) })
      } catch (cause) {
        return error(502, problemOf(cause))
      }
    },
  ],
]
