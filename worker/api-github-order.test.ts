// GitHub deliveries that come late, twice or under a repository's old name (TCK-216, TCK-222), and a push's order.
import { createHmac } from 'node:crypto'
import { describe, expect, test } from 'vitest'
import { HOOK_SECRET, activity, call, env, newIssue, rows } from './api-harness'
import worker from './index'

const SHA = 'a'.repeat(40)
// GitHub's times, a minute apart.
const at = (minute: number) => `2030-01-01T10:${String(minute).padStart(2, '0')}:00Z`

async function deliver(event: string, payload: unknown) {
  const text = JSON.stringify(payload)
  const response = await worker.fetch(
    new Request('https://tack.test/api/github/webhook', {
      method: 'POST',
      headers: { 'x-github-event': event, 'x-hub-signature-256': `sha256=${createHmac('sha256', HOOK_SECRET).update(text).digest('hex')}` },
      body: text,
    }) as Request<unknown, IncomingRequestCfProperties>,
    env,
  )
  expect(response.ok).toBe(true)
}
const repository = (name = 'o/r', minute = 0) => ({ full_name: name, id: 11, updated_at: at(minute) })
const pr = (action: string, minute: number, fields: Record<string, unknown> = {}, repo = repository()) => ({
  action,
  pull_request: {
    number: 5,
    title: 'Fix TCK-1',
    body: null,
    html_url: `https://github.com/${repo.full_name}/pull/5`,
    state: 'open',
    merged: false,
    draft: false,
    updated_at: at(minute),
    user: { login: 'octocat', id: 99 },
    head: { ref: 'x', sha: SHA },
    ...fields,
  },
  repository: repo,
})
const closed = { state: 'closed' }
const merged = { state: 'closed', merged: true }
const pulls = async () => (await call('GET', '/api/issues/1/pull-requests')).body as Record<string, unknown>[]
const status = async () => (await call('GET', '/api/issues/1')).body.status as string
const setStatus = (status: string) => call('PATCH', '/api/issues/1', { status })
const kinds = async () => (await activity(1)).map((event) => event.kind).filter((kind) => kind.startsWith('pr-'))

describe('late and repeated deliveries', () => {
  test('a repeated opened moves nothing again; a later change of stage does', async () => {
    await newIssue()
    await deliver('pull_request', pr('opened', 1))
    expect(await status()).toBe('in-review')
    await setStatus('todo')
    await deliver('pull_request', pr('opened', 1))
    expect(await status()).toBe('todo')
    await deliver('pull_request', pr('review_requested', 2))
    expect(await status()).toBe('in-review')
    await setStatus('todo')
    await deliver('pull_request', pr('synchronize', 3))
    await deliver('pull_request', pr('review_requested', 2))
    expect(await status()).toBe('todo')
  })

  test('nothing from before a merge undoes it, and the same merge again moves and records nothing', async () => {
    await newIssue()
    await deliver('pull_request', pr('closed', 3, merged))
    for (const late of [pr('opened', 1), pr('synchronize', 3), pr('closed', 2, closed)]) await deliver('pull_request', late)
    expect(await pulls()).toMatchObject([{ state: 'merged' }])
    await setStatus('in-progress')
    await deliver('pull_request', pr('closed', 3, merged))
    await deliver('pull_request', pr('edited', 4, merged))
    expect(await status()).toBe('in-progress')
    expect(await kinds()).toEqual(['pr-linked', 'pr-merged'])
  })

  test('a close is recorded once, and again after a reopening', async () => {
    await newIssue()
    await deliver('pull_request', pr('opened', 1))
    await deliver('pull_request', pr('closed', 2, closed))
    await deliver('pull_request', pr('closed', 2, closed))
    await deliver('pull_request', pr('opened', 1))
    expect(await pulls()).toMatchObject([{ state: 'closed' }])
    await deliver('pull_request', pr('reopened', 3))
    await deliver('pull_request', pr('closed', 4, closed))
    expect((await kinds()).filter((kind) => kind === 'pr-closed')).toHaveLength(2)
  })

  test('stages within one second count, and a stage whose own delivery is lost shows in the next', async () => {
    await newIssue()
    await deliver('pull_request', pr('opened', 1, { draft: true }))
    expect(await status()).toBe('in-progress')
    await deliver('pull_request', pr('ready_for_review', 1))
    expect(await status()).toBe('in-review')
    await setStatus('todo')
    await deliver('pull_request', pr('edited', 2, { draft: true }))
    expect(await status()).toBe('in-progress')
    await deliver('pull_request', pr('edited', 3, merged))
    expect(await status()).toBe('done')
  })

  test('reviews: a repeat records nothing, an older one changes nothing, and a dismissed one stays dismissed', async () => {
    await newIssue()
    await deliver('pull_request', pr('opened', 1))
    const review = (state: string, id: number, action = 'submitted') =>
      deliver('pull_request_review', {
        action,
        pull_request: { number: 5 },
        review: { id, state, submitted_at: at(id), user: { login: 'r', id: 7, type: 'User' } },
        repository: repository(),
      })
    const states = async () => (await pulls()).map((pull) => pull.review)
    await review('approved', 11)
    await review('approved', 11)
    await review('approved', 11, 'edited')
    await review('changes_requested', 13)
    await review('approved', 11)
    await review('approved', 11, 'dismissed')
    expect(await states()).toEqual(['changes_requested'])
    await review('changes_requested', 13, 'dismissed')
    await review('changes_requested', 13)
    expect(await states()).toEqual([null])
    await review('commented', 14)
    await review('changes_requested', 13)
    expect(await states()).toEqual([null])
    await review('approved', 15)
    expect(await states()).toEqual(['approved'])
    // A comment came first, though the approval was given before it.
    await rows('DELETE FROM pull_request_reviews')
    await review('commented', 17)
    await review('approved', 16)
    expect(await states()).toEqual(['approved'])
    expect((await activity(1)).filter((event) => event.kind === 'pr-review').map((event) => (event.to as { state: string }).state)).toEqual([
      'approved',
      'changes_requested',
      'approved',
      'approved',
    ])
  })

  test('a check or status that finished stays finished when its start comes after', async () => {
    await newIssue()
    await deliver('pull_request', pr('opened', 1))
    const run = (status: string, conclusion: string | null, started: number, completed: number | null = null) =>
      deliver('check_run', {
        action: conclusion ? 'completed' : 'created',
        check_run: { id: 1, head_sha: SHA, name: 'test', status, conclusion, started_at: at(started), completed_at: completed && at(completed) },
        repository: repository(),
      })
    const checks = async () => (await pulls())[0]!.checks
    await run('completed', 'success', 1, 3)
    await run('in_progress', null, 1)
    expect(await checks()).toBe('passing')
    // The same run started again.
    await run('in_progress', null, 4)
    expect(await checks()).toBe('running')
    await run('completed', 'failure', 4, 5)
    await run('completed', 'success', 1, 3)
    expect(await checks()).toBe('failing')
    await run('completed', 'success', 6, 7)

    const commitStatus = (id: number, state: string) =>
      deliver('status', { id, sha: SHA, context: 'ci', state, target_url: null, repository: repository() })
    await commitStatus(2, 'success')
    await commitStatus(1, 'pending')
    expect(await checks()).toBe('passing')
    await commitStatus(3, 'failure')
    expect(await checks()).toBe('failing')
  })
})

describe('a renamed repository', () => {
  const push = (name: string, minute: number, shas: string[]) =>
    deliver('push', {
      ref: 'refs/heads/main',
      deleted: false,
      repository: repository(name, minute),
      commits: shas.map((sha) => ({
        id: sha,
        message: `TCK-1 ${sha[0]}`,
        url: `https://github.com/${name}/commit/${sha}`,
        distinct: true,
        author: { username: 'octocat' },
      })),
    })

  test('keeps its pull requests, reviews, checks and commits, and a late delivery with the old name changes nothing back (TCK-222)', async () => {
    await newIssue()
    await rows("INSERT INTO github_repos (id, installation_id, full_name, private) VALUES (11, 5, 'o/r', 0)")
    await deliver('pull_request', pr('opened', 1))
    await deliver('pull_request', pr('opened', 1, { number: 6, html_url: 'https://github.com/o/r/pull/6' }))
    await deliver('pull_request_review', {
      action: 'submitted',
      pull_request: { number: 6 },
      review: { id: 1, state: 'approved', user: { login: 'r', id: 7 } },
      repository: repository(),
    })
    await push('o/r', 0, ['1'.repeat(40)])
    const renamed = repository('o/new', 3)
    await deliver('pull_request', pr('closed', 4, merged, renamed))
    await push('o/r', 0, ['1'.repeat(40), '2'.repeat(40)])
    await deliver('pull_request', pr('opened', 1))
    expect(await pulls()).toMatchObject([
      { repo: 'o/new', number: 5, state: 'merged' },
      { repo: 'o/new', number: 6, state: 'open', review: 'approved', url: 'https://github.com/o/new/pull/6' },
    ])
    expect((await call('GET', '/api/issues/1/commits')).body.map((commit: { repo: string }) => commit.repo)).toEqual(['o/new', 'o/new'])
    expect(await rows('SELECT full_name AS name FROM github_repos')).toEqual([{ name: 'o/new' }])
    expect(new Set((await activity(1)).flatMap((event) => (event.to as { repo?: string } | null)?.repo ?? []))).toEqual(new Set(['o/new']))
  })

  test('the two rows a rename left before this are one again at the next delivery', async () => {
    await newIssue()
    const add =
      "INSERT INTO pull_requests (repo, number, title, url, state, author, repo_id) VALUES (?, 5, 'Fix TCK-1', 'https://github.com/x', ?, 'x', 11)"
    await rows(add, 'o/r', 'open')
    await rows(add, 'o/new', 'merged')
    await rows("INSERT INTO issue_pull_requests (issue_number, repo, pr_number) VALUES (1, 'o/r', 5), (1, 'o/new', 5)")
    expect(await pulls()).toHaveLength(2)
    await push('o/new', 3, [SHA])
    expect(await pulls()).toMatchObject([{ repo: 'o/new', state: 'merged' }])
  })

  test('one push’s commits are listed newest first (TCK-223)', async () => {
    await newIssue()
    const shas = ['3', '6', '2', '4', '5', '1'].map((digit) => digit.repeat(40))
    await push('o/r', 0, shas)
    await rows("UPDATE commits SET pushed_at = '2030-01-01T10:00:00.000Z'")
    expect((await call('GET', '/api/issues/1/commits')).body.map((commit: { sha: string }) => commit.sha)).toEqual(shas.toReversed())
  })
})
