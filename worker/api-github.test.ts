// The GitHub webhook, against a real local D1 (worker/api-harness.ts).
import { createHmac } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { HOOK_SECRET, env, call, rows, notifications, newIssue, activity } from './api-harness'
import worker from './index'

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
      user: { login: 'octocat' },
      head: { ref: 'main' },
      ...pr,
    },
    repository: { full_name: 'Reuzehagel/Tack' },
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
    expect((await deliver(pullRequest('synchronize', { title: 'TCK-1' }))).status).toBe(204)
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
    const opened = await deliver(pullRequest('opened', { title: 'Fix tck-1', body: 'Also TCK-3, not TCK-12 or OPS-1', head: { ref: 'tck-2-login' } }))
    expect(opened.body).toEqual({ linked: 3, done: 0 })
    expect((await pullRequests(3)).map((pr) => pr.number)).toEqual([42])

    await deliver(pullRequest('edited', { title: 'Fix TCK-2', head: { ref: 'main' } }))
    expect(await pullRequests(1)).toEqual([])
    expect((await pullRequests(2)).map((pr) => pr.number)).toEqual([42])
    expect(await rows('SELECT count(*) AS n FROM pull_requests')).toEqual([{ n: 1 }])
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

    // GitHub redelivers: nothing moves or is recorded twice. Closing without merging moves nothing either.
    expect((await deliver(payload)).body).toEqual({ linked: 3, done: 0 })
    await call('PATCH', '/api/issues/1', { status: 'todo' })
    expect((await deliver(pullRequest('closed', { title: 'TCK-1', state: 'closed', merged: false }))).body).toEqual({ linked: 1, done: 0 })
    expect((await activity(1)).filter((event) => event.kind === 'pr-merged')).toHaveLength(1)
  })
})
