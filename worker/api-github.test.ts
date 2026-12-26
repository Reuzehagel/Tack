// The GitHub webhook, against a real local D1 (worker/api-harness.ts).
import { createHmac, generateKeyPairSync } from 'node:crypto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { HOOK_SECRET, env, call, rows, notifications, newIssue, activity } from './api-harness'
import worker from './index'

const SHA = 'a'.repeat(40)

describe('GitHub webhook', () => {
  // A pull_request delivery as GitHub sends it, signed with the secret unless told otherwise.
  const pullRequest = (action: string, pr: Record<string, unknown> = {}) => ({
    action,
    pull_request: {
      number: 42,
      title: 'Fix login',
      body: null,
      html_url: 'https://github.com/Reuzehagel/Tack/pull/42',
      state: 'open',
      merged: false,
      draft: false,
      user: { login: 'octocat', id: 583231 },
      head: { ref: 'main', sha: SHA },
      ...pr,
    },
    repository: { full_name: 'Reuzehagel/Tack', id: 11 },
  })
  async function deliver(payload: unknown, { event = 'pull_request', secret = HOOK_SECRET as string | null, sign = (text: string) => text } = {}) {
    const text = JSON.stringify(payload)
    const headers = new Headers({ 'content-type': 'application/json', 'x-github-event': event })
    if (secret !== null) headers.set('x-hub-signature-256', `sha256=${createHmac('sha256', secret).update(sign(text)).digest('hex')}`)
    const response = await worker.fetch(
      new Request('https://tack.test/api/github/webhook', { method: 'POST', headers, body: text }) as Request<unknown, IncomingRequestCfProperties>,
      env,
    )
    const answer = await response.text()
    return { status: response.status, body: answer ? JSON.parse(answer) : null }
  }
  const pullRequests = async (issue: number) => (await call('GET', `/api/issues/${issue}/pull-requests`)).body as { number: number; state: string }[]

  test('a delivery needs the signature of its exact bytes under the secret, and no session', async () => {
    await newIssue()
    const payload = pullRequest('opened', { title: 'Fix TCK-1' })
    expect(await deliver(payload, { secret: null })).toMatchObject({ status: 401, body: { error: expect.any(String) } })
    expect((await deliver(payload, { secret: 'wrong-secret' })).status).toBe(401)
    expect((await deliver(payload, { sign: (text) => `${text} ` })).status).toBe(401)
    expect(await pullRequests(1)).toEqual([])
    expect(await deliver(payload)).toMatchObject({ status: 200, body: { linked: 1, done: 0 } })
    expect(await pullRequests(1)).toEqual([
      {
        repo: 'Reuzehagel/Tack',
        number: 42,
        title: 'Fix TCK-1',
        url: 'https://github.com/Reuzehagel/Tack/pull/42',
        state: 'open',
        author: 'octocat',
        authorId: null,
        draft: false,
        review: null,
        reviewers: [],
        checks: null,
        fixes: true,
        checkList: [],
      },
    ])
  })

  test('without the secret set, every delivery is refused', async () => {
    const answer = await worker.fetch(
      new Request('https://tack.test/api/github/webhook', { method: 'POST', body: '{}' }) as Request<unknown, IncomingRequestCfProperties>,
      { ...env, GITHUB_WEBHOOK_SECRET: '' },
    )
    expect(answer.status).toBe(503)
  })

  test('a ping, another event, an ignored action and an unreadable body change nothing', async () => {
    await newIssue()
    expect((await deliver({ zen: 'Keep it simple.' }, { event: 'ping' })).status).toBe(204)
    expect((await deliver(pullRequest('opened', { title: 'TCK-1' }), { event: 'issues' })).status).toBe(204)
    expect((await deliver(pullRequest('labeled', { title: 'TCK-1' }))).status).toBe(204)
    expect(await deliver(pullRequest('opened', { title: 'TCK-1', html_url: 'javascript:alert(1)' }))).toMatchObject({
      status: 400,
      body: { error: expect.any(String) },
    })
    expect(await rows('SELECT * FROM pull_requests')).toEqual([])
  })

  test('the keys in its title, body and branch link it, an old key included, and an edit relinks it', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue()
    await newIssue()
    await newIssue()
    // TCK-3 moves to WEB as WEB-1; its old key still finds it.
    await call('PATCH', '/api/issues/3', { projectId: 2 })
    const opened = await deliver(
      pullRequest('opened', { title: 'Fix tck-1', body: 'Also TCK-3, not TCK-12 or OPS-1', head: { ref: 'tck-2-login', sha: SHA } }),
    )
    expect(opened.body).toEqual({ linked: 3, done: 0 })
    expect((await pullRequests(3)).map((pr) => pr.number)).toEqual([42])

    await deliver(pullRequest('edited', { title: 'Fix TCK-2', head: { ref: 'main', sha: SHA } }))
    expect(await pullRequests(1)).toEqual([])
    expect((await pullRequests(2)).map((pr) => pr.number)).toEqual([42])
    expect(await rows('SELECT count(*) AS n FROM pull_requests')).toEqual([{ n: 1 }])
  })

  test('a key the description only mentions links the issue but never moves it, and a merge leaves it', async () => {
    await newIssue()
    await newIssue()
    await newIssue()
    const status = async () => (await call('GET', '/api/issues')).body.issues.map((issue: { status: string }) => issue.status)
    const opened = await deliver(pullRequest('opened', { title: 'Fix TCK-1', body: 'Closes TCK-2. Follow-ups: TCK-3' }))
    expect(opened.body).toEqual({ linked: 3, done: 0 })
    expect(await status()).toEqual(['in-review', 'in-review', 'todo'])
    expect(await pullRequests(1)).toMatchObject([{ number: 42, fixes: true }])
    expect(await pullRequests(3)).toMatchObject([{ number: 42, fixes: false }])
    expect((await activity(3)).map((event) => [event.kind, (event.to as { fixes?: boolean } | null)?.fixes])).toEqual([
      ['created', undefined],
      ['pr-linked', false],
    ])
    expect((await activity(1)).find((event) => event.kind === 'pr-linked')!.to).toMatchObject({ fixes: true })

    // An edit that adds a closing word moves it then, the first delivery that moves it.
    await deliver(pullRequest('edited', { title: 'Fix TCK-1', body: 'Closes TCK-2, fixes TCK-3' }))
    expect(await status()).toEqual(['in-review', 'in-review', 'in-review'])
    expect(await pullRequests(3)).toMatchObject([{ fixes: true }])

    // Merged only mentioning TCK-3 again: TCK-1 is Done, TCK-3 stays, and TCK-2 is unlinked.
    const merged = pullRequest('closed', { title: 'Fix TCK-1', body: 'Follow-ups: TCK-3', state: 'closed', merged: true })
    expect((await deliver(merged)).body).toEqual({ linked: 2, done: 1 })
    expect(await status()).toEqual(['done', 'in-review', 'in-review'])
    expect(await pullRequests(2)).toEqual([])
    expect((await activity(3)).filter((event) => event.kind === 'pr-merged')).toEqual([])
  })

  test('merging moves each issue it mentions to Done, records it and tells the assignee, once', async () => {
    await newIssue({ assigneeId: 'grace', status: 'in-progress' })
    await newIssue({ status: 'canceled' })
    await newIssue({ status: 'done' })
    const payload = pullRequest('closed', { title: 'TCK-1 TCK-2 TCK-3', state: 'closed', merged: true })
    expect((await deliver(payload)).body).toEqual({ linked: 3, done: 1 })
    expect((await call('GET', '/api/issues')).body.issues.map((issue: { status: string }) => issue.status)).toEqual(['done', 'canceled', 'done'])
    expect(await pullRequests(1)).toMatchObject([{ state: 'merged' }])

    const merged = (await activity(1)).at(-1)!
    expect(merged).toMatchObject({
      kind: 'pr-merged',
      userId: null,
      from: 'in-progress',
      to: { repo: 'Reuzehagel/Tack', number: 42, title: 'TCK-1 TCK-2 TCK-3', url: 'https://github.com/Reuzehagel/Tack/pull/42' },
    })
    expect(await notifications(merged.id)).toEqual([{ who: 'grace', reason: 'activity' }])

    // GitHub redelivers: nothing moves or is recorded twice. Closing another without merging moves nothing either.
    await call('PATCH', '/api/issues/1', { status: 'todo' })
    expect((await deliver(payload)).body).toEqual({ linked: 3, done: 0 })
    expect((await deliver(pullRequest('closed', { number: 43, title: 'TCK-1', state: 'closed', merged: false }))).body).toEqual({
      linked: 1,
      done: 0,
    })
    expect((await activity(1)).filter((event) => event.kind === 'pr-merged')).toHaveLength(1)
  })
})

describe('GitHub App', () => {
  const APP_SECRET = 'app-secret'
  const connect = () =>
    env.DB.prepare(
      `INSERT INTO github_app (id, app_id, slug, html_url, owner, client_id, client_secret, webhook_secret, private_key)
       VALUES (1, 7, 'tack-test', 'https://github.com/apps/tack-test', 'Reuzehagel', 'Iv1.test', 'client-secret', ?, 'not a key')`,
    )
      .bind(APP_SECRET)
      .run()
  const addRepos = () =>
    env.DB.prepare(
      "INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (11, 5, 'Reuzehagel/Tack', 1), (12, 5, 'Reuzehagel/site', 0)",
    ).run()
  const deliver = (payload: unknown, secret: string = APP_SECRET, event = 'pull_request') => {
    const text = JSON.stringify(payload)
    return worker.fetch(
      new Request('https://tack.test/api/github/webhook', {
        method: 'POST',
        headers: { 'x-github-event': event, 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(text).digest('hex')}` },
        body: text,
      }) as Request<unknown, IncomingRequestCfProperties>,
      env,
    )
  }
  const opened = (repo: string, number: number, title: string, pr: Record<string, unknown> = {}, action = 'opened') => ({
    action,
    pull_request: {
      number,
      title,
      body: null,
      html_url: `https://github.com/${repo}/pull/${number}`,
      state: 'open',
      merged: false,
      draft: false,
      user: { login: 'octocat', id: 583231 },
      head: { ref: 'x', sha: SHA },
      ...pr,
    },
    repository: { full_name: repo, id: repo === 'Reuzehagel/site' ? 12 : 11 },
  })

  test('before an app is made, the page says so and never shows a secret after', async () => {
    expect((await call('GET', '/api/github')).body).toEqual({ app: null, installations: [], repos: [], githubLogin: null })
    await connect()
    const { body } = await call('GET', '/api/github')
    expect(body.app).toEqual({
      slug: 'tack-test',
      htmlUrl: 'https://github.com/apps/tack-test',
      owner: 'Reuzehagel',
      autoStatus: true,
      installUrl: 'https://github.com/apps/tack-test/installations/new',
    })
    expect(JSON.stringify(body)).not.toMatch(/client-secret|app-secret|not a key/)
  })

  test("the manifest goes to the person's or an organization's new-app page, with a signed state", async () => {
    const mine = await call('POST', '/api/github/manifest', {})
    expect(mine.body.action).toMatch(/^https:\/\/github\.com\/settings\/apps\/new\?state=app\.ada\./)
    expect(JSON.parse(mine.body.manifest)).toMatchObject({ redirect_url: 'https://tack.test/api/github/app/created' })
    expect((await call('POST', '/api/github/manifest', { organization: 'utilo' })).body.action).toMatch(
      /^https:\/\/github\.com\/organizations\/utilo\/settings\/apps\/new\?state=/,
    )
    expect((await call('POST', '/api/github/manifest', { organization: 'not/an org' })).status).toBe(400)
    await connect()
    expect((await call('POST', '/api/github/manifest', {})).status).toBe(409)
  })

  test("GitHub's way back needs a state signed for that step, and no session", async () => {
    const forged = await call('GET', '/api/github/app/created?code=abc&state=app.ada.9999999999.forged', undefined, { as: null })
    expect(forged.status).toBe(302)
    expect(forged.headers.get('location')).toMatch(/^\/settings\/github\?error=/)
    const user = await call('GET', '/api/github/user/callback?code=abc&state=nothing', undefined, { as: null })
    expect(user.headers.get('location')).toMatch(/^\/settings\/profile\?error=/)
    expect(await rows('SELECT * FROM github_app')).toEqual([])
  })

  test("linking a GitHub account works only in the browser that started it, whatever the link's state says", async () => {
    await connect()
    const start = await call('POST', '/api/github/user')
    const setCookie = start.headers.get('set-cookie')!
    expect(setCookie).toMatch(/; HttpOnly; Secure; SameSite=Lax; /)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).endsWith('/user') ? Response.json({ id: 9, login: 'octocat' }) : Response.json({ access_token: 't' }),
    )
    const path = `/api/github/user/callback?code=abc&state=${new URL(start.body.url).searchParams.get('state')}`
    const linked = () => rows("SELECT github_login AS login FROM users WHERE id = 'ada'")

    // Someone else's browser: no cookie, or the one of a link they started themselves.
    const theirs = (await call('POST', '/api/github/user', undefined, { as: 'grace' })).headers.get('set-cookie')!.split(';')[0]!
    for (const cookie of ['', theirs]) {
      const refused = await call('GET', path, undefined, { as: null, cookie })
      expect(refused.headers.get('location')).toMatch(/^\/settings\/profile\?error=/)
      expect(refused.headers.get('set-cookie')).toMatch(/^__Host-tack_github_problem=That%20link%20expired/)
    }
    expect(await linked()).toEqual([{ login: null }])

    const done = await call('GET', path, undefined, { as: null, cookie: setCookie.split(';')[0]! })
    expect(done.headers.get('location')).toBe('/settings/profile')
    expect(await linked()).toEqual([{ login: 'octocat' }])
  })

  test('a sign-in GitHub refuses without explaining still says what it answered', async () => {
    await connect()
    const start = await call('POST', '/api/github/user')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'Not Found' }, { status: 404 }))
    const path = `/api/github/user/callback?code=abc&state=${new URL(start.body.url).searchParams.get('state')}`
    const refused = await call('GET', path, undefined, { as: null, cookie: start.headers.get('set-cookie')!.split(';')[0]! })
    expect(new URL(refused.headers.get('location')!, 'https://tack.test').searchParams.get('error')).toBe(
      "GitHub didn't sign you in (404: Not Found)",
    )
    expect(logged).toHaveBeenCalledWith('GitHub sign-in refused', 404, 'Not Found')
  })

  test('the settings list every repository the app sees', async () => {
    await connect()
    await addRepos()
    expect((await call('GET', '/api/github')).body.repos).toEqual([
      { id: 12, fullName: 'Reuzehagel/site', private: false },
      { id: 11, fullName: 'Reuzehagel/Tack', private: true },
    ])
  })

  test("the app's secret signs deliveries, and Reviews lists every repository's pull requests with the issues they mention", async () => {
    await connect()
    await addRepos()
    await newIssue()
    expect((await deliver(opened('Reuzehagel/Tack', 3, 'Fix TCK-1'), APP_SECRET)).status).toBe(200)
    expect((await deliver(opened('Reuzehagel/Tack', 4, 'Docs'), HOOK_SECRET)).status).toBe(200)
    expect((await deliver(opened('Reuzehagel/site', 5, 'Elsewhere'), APP_SECRET)).status).toBe(200)
    expect((await deliver(opened('Reuzehagel/Tack', 6, 'Forged'), 'wrong')).status).toBe(401)
    await env.DB.prepare("UPDATE users SET github_id = 1, github_login = 'OctoCat' WHERE id = 'ada'").run()
    const { body } = await call('GET', '/api/pull-requests')
    expect(body.map((pr: { number: number; issues: number[]; authorId: string }) => [pr.number, pr.issues, pr.authorId])).toEqual([
      [5, [], 'ada'],
      [4, [], 'ada'],
      [3, [1], 'ada'],
    ])
  })

  test('with the automation switch off, a merge links its issues but leaves their status', async () => {
    await connect()
    await call('PATCH', '/api/github', { autoStatus: false })
    await newIssue()
    const merged = { ...opened('Reuzehagel/Tack', 7, 'TCK-1'), action: 'closed' }
    merged.pull_request = { ...merged.pull_request, state: 'closed', merged: true }
    expect(await (await deliver(merged, APP_SECRET)).json()).toEqual({ linked: 1, done: 0 })
    expect(await rows('SELECT status FROM issues')).toEqual([{ status: 'todo' }])
  })

  test('the automation switch, signing out of GitHub and disconnecting', async () => {
    expect((await call('PATCH', '/api/github', { autoStatus: false })).status).toBe(409)
    await connect()
    expect((await call('PATCH', '/api/github', { autoStatus: false })).body.app.autoStatus).toBe(false)
    expect((await call('PATCH', '/api/github', { autoStatus: 'no' })).status).toBe(400)
    const start = await call('POST', '/api/github/user')
    expect(new URL(start.body.url).searchParams.get('redirect_uri')).toBe('https://tack.test/api/github/user/callback')
    await env.DB.prepare("UPDATE users SET github_id = 1, github_login = 'octocat' WHERE id = 'ada'").run()
    expect((await call('DELETE', '/api/github/user')).status).toBe(204)
    expect(await rows("SELECT github_login AS login FROM users WHERE id = 'ada'")).toEqual([{ login: null }])
    await addRepos()
    expect((await call('DELETE', '/api/github')).status).toBe(204)
    expect(await rows('SELECT (SELECT count(*) FROM github_app) + (SELECT count(*) FROM github_repos) AS left')).toEqual([{ left: 0 }])
  })

  test("an agent's token can't reach the GitHub settings", async () => {
    await env.DB.prepare(
      "INSERT INTO users (id, email, name, is_agent, token_hash) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1, 'x')",
    ).run()
    for (const [method, path] of [
      ['GET', '/api/github'],
      ['POST', '/api/github/repos/11/pull-requests'],
      ['POST', '/api/github/pull-requests/merge'],
    ] as const) {
      expect((await call(method, path, undefined, { as: 'claude' })).status).toBe(403)
    }
  })
})

describe('GitHub events', () => {
  const SECRET = 'app-secret'
  const connect = (privateKey = 'not a key') =>
    env.DB.prepare(
      `INSERT INTO github_app (id, app_id, slug, html_url, owner, client_id, client_secret, webhook_secret, private_key)
       VALUES (1, 7, 'tack-test', 'https://github.com/apps/tack-test', 'Reuzehagel', 'Iv1.test', 'client-secret', ?, ?)`,
    )
      .bind(SECRET, privateKey)
      .run()
  const deliver = async (event: string, payload: unknown) => {
    const text = JSON.stringify(payload)
    const response = await worker.fetch(
      new Request('https://tack.test/api/github/webhook', {
        method: 'POST',
        headers: { 'x-github-event': event, 'x-hub-signature-256': `sha256=${createHmac('sha256', SECRET).update(text).digest('hex')}` },
        body: text,
      }) as Request<unknown, IncomingRequestCfProperties>,
      env,
    )
    return response.status
  }
  const repository = { full_name: 'Reuzehagel/Tack', id: 11 }
  // A push's commit; distinct false is one already pushed, like main's commits in a merge from main.
  const commit = (sha: string, message: string, distinct = true) => ({
    id: sha,
    message,
    url: `https://github.com/Reuzehagel/Tack/commit/${sha}`,
    distinct,
    author: { name: 'Ada', username: 'Reuzehagel' },
  })
  const pr = (action: string, fields: Record<string, unknown> = {}) => ({
    action,
    pull_request: {
      number: 5,
      title: 'Fix TCK-1',
      body: null,
      html_url: 'https://github.com/Reuzehagel/Tack/pull/5',
      state: 'open',
      merged: false,
      draft: false,
      user: { login: 'Reuzehagel', id: 99 },
      head: { ref: 'x', sha: SHA },
      ...fields,
    },
    repository,
  })
  const statuses = async () => (await rows('SELECT status FROM issues ORDER BY number')).map((row) => row.status)
  const pulls = async () =>
    (await call('GET', '/api/issues/1/pull-requests')).body as {
      draft: boolean
      review: string | null
      reviewers: unknown[]
      checks: string | null
      checkList: unknown[]
    }[]

  test('a draft moves its issues to In Progress, ready for review to In Review, never backwards, and only on a change of stage', async () => {
    await connect()
    await newIssue({ status: 'backlog' })
    await newIssue({ status: 'in-review' })
    await newIssue({ status: 'done' })
    expect(await deliver('pull_request', pr('opened', { title: 'TCK-1 TCK-2 TCK-3', draft: true }))).toBe(200)
    expect(await statuses()).toEqual(['in-progress', 'in-review', 'done'])
    const moved = (await activity(1)).filter((event) => event.kind.startsWith('pr-'))
    expect(moved).toMatchObject([
      { kind: 'pr-linked', to: { repo: 'Reuzehagel/Tack', number: 5 } },
      { kind: 'pr-moved', from: 'backlog', to: { number: 5, status: 'in-progress' } },
    ])
    expect(await pulls()).toMatchObject([{ draft: true }])

    await deliver('pull_request', pr('ready_for_review', { title: 'TCK-1 TCK-2 TCK-3' }))
    expect(await statuses()).toEqual(['in-review', 'in-review', 'done'])
    // Someone moves it back by hand; an edit or a new commit leaves it there, and nothing is linked twice.
    await call('PATCH', '/api/issues/1', { status: 'in-progress' })
    await deliver('pull_request', pr('synchronize', { title: 'TCK-1 TCK-2 TCK-3', head: { ref: 'x', sha: 'b'.repeat(40) } }))
    expect(await statuses()).toEqual(['in-progress', 'in-review', 'done'])
    expect((await activity(1)).filter((event) => event.kind === 'pr-linked')).toHaveLength(1)
    // An edit that mentions a new issue moves that one.
    await newIssue()
    await deliver('pull_request', pr('edited', { title: 'TCK-1 TCK-2 TCK-3 TCK-4' }))
    expect(await statuses()).toEqual(['in-progress', 'in-review', 'done', 'in-review'])
  })

  test('with moving off, links and closes are still recorded but nothing moves', async () => {
    await connect()
    await call('PATCH', '/api/github', { autoStatus: false })
    await newIssue()
    await deliver('pull_request', pr('opened'))
    await deliver('pull_request', pr('closed', { state: 'closed' }))
    expect(await statuses()).toEqual(['todo'])
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created', 'pr-linked', 'pr-closed'])
  })

  test("reviews: each reviewer's latest counts, a comment doesn't undo an approval, a change request wins, and the author hears of it", async () => {
    await connect()
    await env.DB.prepare("UPDATE users SET github_id = 99, github_login = 'Reuzehagel' WHERE id = 'ada'").run()
    await newIssue({ assigneeId: 'grace' })
    await deliver('pull_request', pr('opened'))
    const review = (state: string, id: number, action = 'submitted') => ({
      action,
      pull_request: { number: 5 },
      review: { state, user: { login: `r${id}`, id } },
      repository,
    })
    await deliver('pull_request_review', review('approved', 1))
    await deliver('pull_request_review', review('commented', 1))
    expect(await pulls()).toMatchObject([{ review: 'approved' }])
    await deliver('pull_request_review', review('changes_requested', 2))
    expect(await pulls()).toMatchObject([{ review: 'changes_requested' }])
    await deliver('pull_request_review', review('changes_requested', 2, 'dismissed'))
    expect(await pulls()).toMatchObject([{ review: 'approved' }])
    // The dismissed reviewer drops out; Ada's linked GitHub account names her; GitHub's user type Bot, not the login,
    // makes an agent.
    await deliver('pull_request_review', review('commented', 99))
    const typed = (login: string, id: number, type: string) => ({
      ...review('commented', id),
      review: { state: 'commented', user: { login, id, type } },
    })
    await deliver('pull_request_review', typed('Copilot', 7, 'Bot'))
    await deliver('pull_request_review', typed('not-a[bot]', 8, 'User'))
    // Reviews delivered in the same millisecond tie on updated_at, so the order isn't checked.
    const reviewers = (await pulls())[0]!.reviewers
    expect(reviewers).toHaveLength(4)
    expect(reviewers).toEqual(
      expect.arrayContaining([
        { login: 'r1', state: 'approved', bot: false, userId: null },
        { login: 'Copilot', state: 'commented', bot: true, userId: null },
        { login: 'not-a[bot]', state: 'commented', bot: false, userId: null },
        { login: 'r99', state: 'commented', bot: false, userId: 'ada' },
      ]),
    )
    // A later review by the same account takes its latest type.
    await deliver('pull_request_review', typed('Copilot', 7, 'User'))
    expect((await pulls())[0]!.reviewers).toContainEqual({ login: 'Copilot', state: 'commented', bot: false, userId: null })

    const reviews = (await activity(1)).filter((event) => event.kind === 'pr-review')
    expect(reviews.map((event) => (event.to as { state: string }).state)).toEqual(['approved', 'changes_requested'])
    expect(await notifications(reviews[0]!.id)).toEqual([
      { who: 'ada', reason: 'mention' },
      { who: 'grace', reason: 'activity' },
    ])
  })

  test('checks on the head commit: a failure, then a rerun that passes, and a failing status', async () => {
    await connect()
    await newIssue({ assigneeId: 'grace' })
    await deliver('pull_request', pr('opened'))
    const run = (id: number, status: string, conclusion: string | null, sha = SHA) => ({
      action: status === 'completed' ? 'completed' : 'created',
      check_run: {
        id,
        head_sha: sha,
        name: 'test',
        status,
        conclusion,
        html_url: `https://github.com/Reuzehagel/Tack/runs/${id}`,
        started_at: '2026-12-19T10:00:00Z',
        completed_at: status === 'completed' ? '2026-12-19T10:03:05Z' : null,
      },
      repository,
    })
    expect(await pulls()).toMatchObject([{ checks: null }])
    await deliver('check_run', run(1, 'queued', null))
    expect(await pulls()).toMatchObject([{ checks: 'running' }])
    await deliver('check_run', run(1, 'completed', 'failure'))
    expect(await pulls()).toMatchObject([{ checks: 'failing' }])
    await deliver('check_run', run(2, 'completed', 'success'))
    await deliver('check_run', run(3, 'completed', 'failure', 'c'.repeat(40)))
    expect(await pulls()).toMatchObject([{ checks: 'passing' }])
    await deliver('status', { sha: SHA, context: 'deploy', state: 'error', target_url: 'https://ci.example.com/42', repository })
    expect(await pulls()).toMatchObject([{ checks: 'failing' }])
    // Each check, failing first: the status with its link and no times, then the rerun that passed.
    expect((await pulls())[0]!.checkList).toEqual([
      { name: 'deploy', state: 'failing', url: 'https://ci.example.com/42', startedAt: null, completedAt: null },
      {
        name: 'test',
        state: 'passing',
        url: 'https://github.com/Reuzehagel/Tack/runs/2',
        startedAt: '2026-12-19T10:00:00Z',
        completedAt: '2026-12-19T10:03:05Z',
      },
    ])

    // Each change to failing or passing is recorded once and tells the assignee; running, a redelivery and the other
    // commit's run record nothing. Moving the PR to a commit whose checks already failed records that.
    await deliver('status', { sha: SHA, context: 'deploy', state: 'error', target_url: 'https://ci.example.com/42', repository })
    await deliver('pull_request', pr('synchronize', { head: { ref: 'x', sha: 'c'.repeat(40) } }))
    const checks = (await activity(1)).filter((event) => event.kind === 'pr-checks')
    expect(checks.map((event) => event.to)).toEqual([
      { repo: 'Reuzehagel/Tack', number: 5, title: 'Fix TCK-1', url: 'https://github.com/Reuzehagel/Tack/pull/5', checks: 'failing', sha: SHA },
      expect.objectContaining({ checks: 'passing', sha: SHA }),
      expect.objectContaining({ checks: 'failing', sha: SHA }),
      expect.objectContaining({ checks: 'failing', sha: 'c'.repeat(40) }),
    ])
    expect(await notifications(checks[0]!.id)).toEqual([{ who: 'grace', reason: 'activity' }])
  })

  test('a push keeps the commits that mention an issue; a tag changes nothing', async () => {
    await connect()
    await newIssue()
    const push = {
      ref: 'refs/heads/main',
      deleted: false,
      repository,
      commits: [commit(SHA, 'Fix tck-1\n\nMore words'), commit('b'.repeat(40), 'Unrelated')],
    }
    expect(await deliver('push', push)).toBe(204)
    expect(await deliver('push', { ...push, ref: 'refs/tags/v1' })).toBe(204)
    expect(await deliver('push', push)).toBe(204)
    expect((await call('GET', '/api/issues/1/commits')).body).toEqual([
      {
        repo: 'Reuzehagel/Tack',
        sha: SHA,
        message: 'Fix tck-1',
        url: `https://github.com/Reuzehagel/Tack/commit/${SHA}`,
        author: 'Reuzehagel',
        authorId: null,
        pushedAt: expect.any(String),
      },
    ])
    expect(await rows('SELECT count(*) AS n FROM commits')).toEqual([{ n: 1 }])
  })

  test("a push to a key's branch links its new commits to that issue too, not those pushed before", async () => {
    await connect()
    await newIssue()
    await newIssue()
    const push = {
      ref: 'refs/heads/tck-1-fix-the-login',
      deleted: false,
      repository,
      commits: [
        commit('1'.repeat(40), 'Fix the login'),
        commit('2'.repeat(40), 'Also tck-2'),
        commit('3'.repeat(40), 'From main', false),
        commit('4'.repeat(40), 'From main, tck-2', false),
      ],
    }
    expect(await deliver('push', push)).toBe(204)
    expect(await deliver('push', push)).toBe(204)
    expect(await rows('SELECT issue_number AS issue, substr(sha, 1, 1) AS sha FROM issue_commits ORDER BY sha, issue')).toEqual([
      { issue: 1, sha: '1' },
      { issue: 1, sha: '2' },
      { issue: 2, sha: '2' },
      { issue: 2, sha: '4' },
    ])
  })

  test('a commit finds the issues its keys name now or named before, each once, and no other', async () => {
    await connect()
    await call('POST', '/api/projects', { name: 'Website', key: 'AB1' })
    await call('POST', '/api/projects', { name: 'Shop', key: 'AB12' })
    for (let issue = 0; issue < 7; issue++) await newIssue()
    // AB12-1 is issue 7, once TCK-7. AB1-1 is 2 and AB1-2 is 3, once TCK-2 and TCK-3; then AB1 becomes WEB, so both have
    // three keys.
    await call('PATCH', '/api/issues/7', { projectId: 3 })
    await call('PATCH', '/api/issues/2', { projectId: 2 })
    await call('PATCH', '/api/issues/3', { projectId: 2 })
    expect((await call('PATCH', '/api/projects/2', { key: 'WEB' })).status).toBe(200)
    // Issue 1 is TCK-1 now and, as only an old database could have it, by a former key too.
    await env.DB.prepare("INSERT INTO issue_former_keys (key, issue_number) VALUES ('TCK-1', 1)").run()
    const cases: [message: string, issues: number[]][] = [
      ['TCK-1', [1]],
      ['tck-1, TCK-1 and Tck-1', [1]],
      ['TCK-2 and WEB-1 and AB1-1', [2]],
      ['ab1-2', [3]],
      ['AB12-1', [7]],
      ['TCK-7/WEB-2', [3, 7]],
      ['TCK-007, TCK-04, TCK-0', []],
      ['TCK-99, AB1-99, WEB-3', []],
      ['NOPE-1', []],
      ['xTCK-1, TCK-1x, TCK-12', []],
      // Past what a number holds exactly, and past SQLite's largest.
      ['TCK-9007199254740993, TCK-9223372036854775808, TCK-99999999999999999999999', []],
      ['TCK-4 beside TCK-99999999999999999999999', [4]],
    ]
    const sha = (at: number) => at.toString(16).padStart(40, '0')
    const commits = cases.map(([message], at) => commit(sha(at), message))
    expect(await deliver('push', { ref: 'refs/heads/main', deleted: false, repository, commits })).toBe(204)
    const links = await rows('SELECT sha, issue_number AS issue FROM issue_commits ORDER BY issue')
    expect(cases.map(([message], at) => [message, links.filter((link) => link.sha === sha(at)).map((link) => link.issue)])).toEqual(cases)
  })

  test('two pull requests on one head commit each record its checks once, and one with no head commit none', async () => {
    await connect()
    await newIssue()
    await newIssue()
    await newIssue()
    await deliver('pull_request', pr('opened'))
    await deliver('pull_request', pr('opened', { number: 6, title: 'Fix TCK-1 and TCK-2' }))
    // Stored before Tack kept head commits.
    await env.DB.batch([
      env.DB.prepare("INSERT INTO pull_requests (repo, number, title, url, state, author) VALUES (?, 7, 'x', 'x', 'open', 'x')").bind(
        repository.full_name,
      ),
      env.DB.prepare('INSERT INTO issue_pull_requests (issue_number, repo, pr_number) VALUES (3, ?, 7)').bind(repository.full_name),
    ])
    const status = { sha: SHA, context: 'ci', state: 'success', target_url: null, repository }
    await Promise.all([1, 2, 3].map((id) => deliver('status', { ...status, id })))
    expect(
      await rows(
        "SELECT issue_number AS issue, json_extract(to_value, '$.number') AS pr FROM issue_events WHERE kind = 'pr-checks' ORDER BY issue, pr",
      ),
    ).toEqual([
      { issue: 1, pr: 5 },
      { issue: 1, pr: 6 },
      { issue: 2, pr: 6 },
    ])
  })

  // Both ran once per commit or check, so with 50,000 issues a push or a CI run held every other request for seconds.
  test('a push and a check look up the issues and links they need, never reading them all', async () => {
    await connect()
    const { DB } = env
    // How SQLite would run the one statement the delivery prepares that matches.
    const plan = async (event: string, payload: unknown, match: string, bindings: string[]) => {
      const prepared: string[] = []
      env.DB = { prepare: (sql: string) => (prepared.push(sql), DB.prepare(sql)), batch: DB.batch.bind(DB) } as D1Database
      try {
        expect(await deliver(event, payload)).toBe(204)
      } finally {
        env.DB = DB
      }
      const found = prepared.filter((sql) => sql.includes(match))
      expect(found).toHaveLength(1)
      return (await rows(`EXPLAIN QUERY PLAN ${found[0]}`, ...bindings)).map((step) => String(step.detail))
    }
    const push = { ref: 'refs/heads/main', deleted: false, repository, commits: [commit(SHA, 'TCK-1')] }
    const steps = await plan('push', push, 'INSERT OR IGNORE INTO issue_commits', ['["TCK-1"]', 'r', SHA])
    expect(steps).toContain('SEARCH issues USING COVERING INDEX issues_by_key (project_id=? AND key_number=?)')
    expect(steps.filter((step) => step.startsWith('SCAN issue'))).toEqual([])
    const status = { sha: SHA, context: 'ci', state: 'success', target_url: null, repository }
    expect((await plan('status', status, "'pr-checks'", ['r', SHA])).filter((step) => step.includes(' link '))).toEqual([
      'SEARCH link USING INDEX issue_pull_requests_by_pull_request (repo=? AND pr_number=?)',
    ])
  })

  test('installation events add and remove repositories, and an uninstall forgets them', async () => {
    await connect()
    const installation = { id: 5, account: { login: 'Reuzehagel', type: 'User' } }
    const repo = (id: number, name: string) => ({ id, full_name: name, private: false })
    await deliver('installation_repositories', {
      action: 'added',
      installation,
      repositories_added: [repo(11, 'Reuzehagel/Tack'), repo(12, 'Reuzehagel/site')],
      repositories_removed: [],
    })
    await deliver('installation_repositories', {
      action: 'removed',
      installation,
      repositories_added: [],
      repositories_removed: [repo(12, 'Reuzehagel/site')],
    })
    expect(await rows('SELECT id FROM github_repos')).toEqual([{ id: 11 }])
    expect(await rows('SELECT account FROM github_installations')).toEqual([{ account: 'Reuzehagel' }])
    await deliver('installation', { action: 'deleted', installation })
    expect(await rows('SELECT (SELECT count(*) FROM github_repos) + (SELECT count(*) FROM github_installations) AS n')).toEqual([{ n: 0 }])
  })

  describe('merging from the issue page', () => {
    afterEach(() => vi.restoreAllMocks())
    const merge = (number = 5) => call('POST', '/api/github/pull-requests/merge', { repo: 'Reuzehagel/Tack', number })
    // GitHub as the merge sees it: an installation token, then the merge, whose request it records.
    const fakeGitHub = (answer = () => Response.json({ merged: true })) => {
      const merges: unknown[] = []
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = String(input instanceof Request ? input.url : input)
        if (url.endsWith('/app/installations/5/access_tokens')) return Response.json({ token: 'installation-token' })
        if (url.endsWith('/repos/Reuzehagel/Tack/pulls/5/merge') && init?.method === 'PUT') {
          merges.push(JSON.parse(String(init.body)))
          return answer()
        }
        return new Response('{}', { status: 404 })
      })
      return merges
    }
    const ready = async () => {
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
      await connect(privateKey.export({ type: 'pkcs1', format: 'pem' }).toString())
      await env.DB.prepare("INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (11, 5, 'Reuzehagel/Tack', 0)").run()
      await newIssue()
      await deliver('pull_request', pr('opened'))
    }

    test('squash-merges an open pull request at the head commit Tack shows, and leaves the rest to the merged delivery', async () => {
      await ready()
      const merges = fakeGitHub()
      expect((await merge()).status).toBe(204)
      expect(merges).toEqual([{ merge_method: 'squash', sha: SHA }])
      expect(await statuses()).toEqual(['in-review'])
    })

    test('refuses a draft, a closed one, an unknown one, and one an open blocking question holds', async () => {
      await ready()
      const merges = fakeGitHub()
      expect((await merge(6)).status).toBe(404)
      expect((await call('POST', '/api/github/pull-requests/merge', { repo: 'Reuzehagel/Tack' })).status).toBe(400)
      await deliver('pull_request', pr('converted_to_draft', { draft: true }))
      expect((await merge()).status).toBe(409)
      await deliver('pull_request', pr('ready_for_review'))
      const asked = await call('POST', '/api/issues/1/questions', {
        body: 'Ship it?',
        options: [
          { label: 'Yes', reason: 'Ready' },
          { label: 'No', reason: 'Not yet' },
        ],
        askedOf: 'grace',
      })
      expect(await merge()).toMatchObject({ status: 409, body: { error: 'TCK-1 is waiting on an answer' } })
      await call('DELETE', `/api/issues/1/questions/${asked.body.id}`)
      await deliver('pull_request', pr('closed', { state: 'closed' }))
      expect((await merge()).status).toBe(409)
      expect(merges).toEqual([])
    })

    test('says what GitHub refused, and that an app from before asks to read only', async () => {
      await ready()
      fakeGitHub(() => Response.json({ message: 'Required status check "test" is failing.' }, { status: 405 }))
      expect(await merge()).toMatchObject({ status: 502, body: { error: 'Required status check "test" is failing.' } })
      vi.restoreAllMocks()
      fakeGitHub(() => Response.json({ message: 'Resource not accessible by integration' }, { status: 403 }))
      expect((await merge()).body.error).toMatch(/accept its new permissions/)
    })
  })

  describe('bringing in past pull requests', () => {
    afterEach(() => vi.restoreAllMocks())

    test("reads a repository's recent pull requests, linking the issues they mention without moving them or recording anything", async () => {
      const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
      await connect(privateKey.export({ type: 'pkcs1', format: 'pem' }).toString())
      await env.DB.prepare("INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (11, 5, 'Reuzehagel/Tack', 0)").run()
      await newIssue()
      const pull = { ...pr('opened').pull_request, title: 'Old fix for TCK-1', state: 'closed', merged_at: '2026-12-01T00:00:00Z' }
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input instanceof Request ? input.url : input)
        if (url.endsWith('/app/installations/5/access_tokens')) return Response.json({ token: 'installation-token' })
        if (url.includes('/repos/Reuzehagel/Tack/pulls')) return Response.json([pull])
        return new Response('{}', { status: 404 })
      })
      expect((await call('POST', '/api/github/repos/11/pull-requests')).body).toEqual({ count: 1 })
      expect(await pulls()).toMatchObject([{ state: 'merged' }])
      expect(await statuses()).toEqual(['todo'])
      expect((await activity(1)).map((event) => event.kind)).toEqual(['created'])
    })

    test('needs the app and a repository it sees, and says what GitHub refused', async () => {
      expect((await call('POST', '/api/github/repos/11/pull-requests')).status).toBe(409)
      await connect()
      expect((await call('POST', '/api/github/repos/11/pull-requests')).status).toBe(404)
      await env.DB.prepare("INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (11, 5, 'Reuzehagel/Tack', 0)").run()
      // 'not a key' can't sign GitHub's JWT, so no request reaches GitHub.
      const refused = await call('POST', '/api/github/repos/11/pull-requests')
      expect(refused.status).toBe(502)
      expect(refused.body.error).toEqual(expect.any(String))
    })
  })
})
