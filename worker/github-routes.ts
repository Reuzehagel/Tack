// Settings → GitHub and Preferences → Connections: creating Tack's GitHub App, installing it, linking a person's GitHub
// account and a project's repositories. The webhook itself is in github-webhook.ts.
import { createState, verifyState } from './auth'
import { parsePullRequestEvent } from './github'
import {
  type GitHubApp,
  GitHubError,
  convertManifest,
  getApp,
  github,
  githubUser,
  installationToken,
  manifest,
  publicOrigin,
  syncInstallations,
} from './github-app'
import { projectKeys, storePullRequest } from './github-webhook'

type User = { id: string }

const error = (status: number, message: string) => Response.json({ error: message }, { status })

// Back to a page of the app, saying what went wrong in `error` when something did.
const back = (to: string, problem?: string) => {
  const url = new URL(to, 'https://tack.invalid')
  if (problem) url.searchParams.set('error', problem)
  return new Response(null, { status: 302, headers: { location: url.pathname + url.search } })
}

const problemOf = (cause: unknown) => {
  if (cause instanceof GitHubError) return cause.message
  console.error('GitHub', cause)
  return 'Something went wrong talking to GitHub. Try again.'
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

// GitHub's account and organization names: letters, digits and single hyphens, at most 39.
const loginPattern = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

async function status(db: D1Database, user: User) {
  const app = await getApp(db)
  const [installations, repos, me] = await Promise.all([
    db.prepare('SELECT id, account, account_type AS accountType FROM github_installations ORDER BY account COLLATE NOCASE').all(),
    db
      .prepare('SELECT id, full_name AS fullName, private, project_id AS projectId FROM github_repos ORDER BY full_name COLLATE NOCASE')
      .all<{ id: number; fullName: string; private: number; projectId: number | null }>(),
    db.prepare('SELECT github_login AS githubLogin FROM users WHERE id = ?').bind(user.id).first<{ githubLogin: string | null }>(),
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
export async function githubCallbacks(request: Request, env: Env, path: string): Promise<Response | null> {
  if (request.method !== 'GET') return null
  const db = env.DB
  const params = new URL(request.url).searchParams

  if (path === '/api/github/app/created') {
    if (!(await verifyState(params.get('state'), 'app', env.SESSION_SECRET))) return back('/settings/github', 'That link expired. Start again.')
    if (await getApp(db)) return back('/settings/github', 'Tack is already connected to a GitHub App')
    try {
      const app = await convertManifest(params.get('code') ?? '')
      await db
        .prepare(
          `INSERT INTO github_app (id, app_id, slug, html_url, owner, client_id, client_secret, webhook_secret, private_key)
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        )
        .bind(app.appId, app.slug, app.htmlUrl, app.owner, app.clientId, app.clientSecret, app.webhookSecret, app.privateKey)
        .run()
      return back('/settings/github')
    } catch (cause) {
      return back('/settings/github', problemOf(cause))
    }
  }

  if (path === '/api/github/installed') {
    const app = await getApp(db)
    if (!app) return back('/settings/github', 'Connect GitHub first')
    try {
      await syncInstallations(db, app)
      return back('/settings/github')
    } catch (cause) {
      return back('/settings/github', problemOf(cause))
    }
  }

  if (path === '/api/github/user/callback') {
    const page = '/issues?preferences=connections'
    const userId = await verifyState(params.get('state'), 'user', env.SESSION_SECRET)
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
  }

  return null
}

// A repository's 100 most recently updated pull requests, open or closed, stored as a webhook delivery would store
// them, without recording activity or moving issues: they happened before the link. GitHub's list says merged_at
// where a delivery says merged.
async function backfill(db: D1Database, app: GitHubApp, repo: { id: number; fullName: string; installationId: number }) {
  const token = await installationToken(app, repo.installationId)
  const pulls = await github<Record<string, unknown>[]>(`/repos/${repo.fullName}/pulls?state=all&sort=updated&direction=desc&per_page=100`, { token })
  const keys = await projectKeys(db)
  for (const pr of pulls) {
    const parsed = parsePullRequestEvent(
      {
        action: 'opened',
        pull_request: { ...pr, merged: pr.merged_at !== null && pr.merged_at !== undefined },
        repository: { full_name: repo.fullName, id: repo.id },
      },
      keys,
    )
    if (parsed.ok && parsed.value) await storePullRequest(db, parsed.value, { record: false, autoStatus: false })
  }
}

// The routes behind a session. Agents get a 403 on them, as on invites and agents (index.ts).
export async function githubRoutes(request: Request, env: Env, path: string, user: User): Promise<Response | null> {
  const db = env.DB

  if (path === '/api/github' && request.method === 'GET') return Response.json(await status(db, user))

  // What the app's page posts to GitHub to make the app: GitHub's own page then shows it, to name and create.
  if (path === '/api/github/manifest' && request.method === 'POST') {
    if (await getApp(db)) return error(409, 'Tack is already connected to a GitHub App')
    const organization = ((await readJson(request)) as { organization?: unknown } | undefined)?.organization ?? ''
    if (typeof organization !== 'string' || (organization !== '' && !loginPattern.test(organization))) {
      return error(400, "That isn't a GitHub organization name")
    }
    const state = await createState('app', user.id, env.SESSION_SECRET)
    const base = organization ? `https://github.com/organizations/${organization}/settings/apps/new` : 'https://github.com/settings/apps/new'
    return Response.json({ action: `${base}?state=${encodeURIComponent(state)}`, manifest: JSON.stringify(manifest(publicOrigin(request))) })
  }

  if (path === '/api/github' && request.method === 'PATCH') {
    const autoStatus = ((await readJson(request)) as { autoStatus?: unknown } | undefined)?.autoStatus
    if (typeof autoStatus !== 'boolean') return error(400, 'autoStatus must be true or false')
    const changed = await db.prepare('UPDATE github_app SET auto_status = ? WHERE id = 1').bind(Number(autoStatus)).run()
    if (!changed.meta.changes) return error(409, 'Connect GitHub first')
    return Response.json(await status(db, user))
  }

  // Forgets the app, its installations and the repositories' project links. Pull requests already stored stay on their
  // issues. The app itself stays on GitHub until someone deletes it there.
  if (path === '/api/github' && request.method === 'DELETE') {
    await db.batch([db.prepare('DELETE FROM github_repos'), db.prepare('DELETE FROM github_installations'), db.prepare('DELETE FROM github_app')])
    return new Response(null, { status: 204 })
  }

  if (path === '/api/github/sync' && request.method === 'POST') {
    const app = await getApp(db)
    if (!app) return error(409, 'Connect GitHub first')
    try {
      await syncInstallations(db, app)
    } catch (cause) {
      return error(502, problemOf(cause))
    }
    return Response.json(await status(db, user))
  }

  // Where to send the browser to link the signed-in person's GitHub account.
  if (path === '/api/github/user' && request.method === 'POST') {
    const app = await getApp(db)
    if (!app) return error(409, "GitHub isn't connected to Tack yet: Settings → GitHub does that")
    const url = new URL('https://github.com/login/oauth/authorize')
    url.searchParams.set('client_id', app.clientId)
    url.searchParams.set('redirect_uri', `${publicOrigin(request)}/api/github/user/callback`)
    url.searchParams.set('state', await createState('user', user.id, env.SESSION_SECRET))
    return Response.json({ url: url.href })
  }

  if (path === '/api/github/user' && request.method === 'DELETE') {
    await db.prepare('UPDATE users SET github_id = NULL, github_login = NULL WHERE id = ?').bind(user.id).run()
    return new Response(null, { status: 204 })
  }

  // The repositories a project is linked to, all at once: each one named moves here from any other project, and the
  // project's others are unlinked.
  const projectRepos = path.match(/^\/api\/projects\/(\d+)\/repos$/)
  if (projectRepos && request.method === 'PUT') {
    const id = Number(projectRepos[1])
    const repoIds = ((await readJson(request)) as { repoIds?: unknown } | undefined)?.repoIds
    if (!Array.isArray(repoIds) || !repoIds.every((repo) => Number.isSafeInteger(repo) && repo > 0)) {
      return error(400, 'repoIds must be a list of GitHub repository ids')
    }
    if (!(await db.prepare('SELECT 1 FROM projects WHERE id = ?').bind(id).first())) return error(404, 'No such project')
    const ids = JSON.stringify([...new Set(repoIds as number[])])
    const known = await db
      .prepare('SELECT count(*) AS count FROM github_repos WHERE id IN (SELECT value FROM json_each(?))')
      .bind(ids)
      .first<{ count: number }>()
    if (known!.count !== JSON.parse(ids).length) return error(400, "Tack's GitHub App can't see one of those repositories")
    // The repositories new to this project, whose pull requests so far are read once they're linked.
    const newcomers = await db
      .prepare(
        'SELECT id, full_name AS fullName, installation_id AS installationId FROM github_repos WHERE id IN (SELECT value FROM json_each(?)) AND project_id IS NOT ?',
      )
      .bind(ids, id)
      .all<{ id: number; fullName: string; installationId: number }>()
    await db.batch([
      db.prepare('UPDATE github_repos SET project_id = NULL WHERE project_id = ? AND id NOT IN (SELECT value FROM json_each(?))').bind(id, ids),
      db.prepare('UPDATE github_repos SET project_id = ? WHERE id IN (SELECT value FROM json_each(?))').bind(id, ids),
    ])
    const app = await getApp(db)
    if (app) {
      try {
        await Promise.all(newcomers.results.map((repo) => backfill(db, app, repo)))
      } catch (cause) {
        // The link stands; its pull requests still arrive as they change.
        console.error('GitHub backfill', cause)
      }
    }
    return Response.json((await status(db, user)).repos)
  }

  return null
}
