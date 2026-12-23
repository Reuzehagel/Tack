// Comments and the Inbox, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, rows, notifications, newIssue, comment, activity } from './api-harness'

describe('comments', () => {
  test('POST /api/issues/:number/comments adds a comment or a one-level reply', async () => {
    await newIssue()
    const parent = await comment(1, 'Question for @grace hopper')
    expect(parent).toMatchObject({ parentId: null, mentions: ['grace'] })
    expect(await comment(1, 'Answer', { as: 'grace', parentId: parent.id })).toMatchObject({ parentId: parent.id })

    const reply = (await activity(1)).at(-1)!
    expect(await call('POST', '/api/issues/1/comments', { body: 'Deeper', parentId: reply.id })).toMatchObject({
      status: 400,
      body: { error: `Replies go one level deep: reply to comment ${parent.id}, which that one answers` },
    })
    await newIssue()
    expect((await call('POST', '/api/issues/2/comments', { body: 'Elsewhere', parentId: parent.id })).status).toBe(404)
    expect((await call('POST', '/api/issues/9/comments', { body: 'Nowhere' })).status).toBe(404)
  })

  test('PATCH /api/issues/:number/comments/:id edits only your own comment', async () => {
    await newIssue()
    const { id } = await comment(1, 'Mine')
    expect((await call('PATCH', `/api/issues/1/comments/${id}`, { body: 'Taken over' }, { as: 'grace' })).status).toBe(404)
    const edited = await call('PATCH', `/api/issues/1/comments/${id}`, { body: 'Mine, edited' })
    expect(edited).toMatchObject({ status: 200, body: { body: 'Mine, edited', editedAt: expect.any(String), userId: 'ada' } })
    expect((await activity(1)).find((event) => event.id === id)).toMatchObject({ body: 'Mine, edited' })
  })

  test('DELETE /api/issues/:number/comments/:id deletes only your own, with its replies and every reaction on them', async () => {
    await newIssue()
    const kept = await comment(1, 'Unrelated')
    const parent = await comment(1, 'Parent')
    const reply = await comment(1, 'Reply', { as: 'grace', parentId: parent.id })
    for (const id of [kept.id, parent.id, reply.id]) await call('POST', `/api/issues/1/comments/${id}/reactions`, { emoji: '👍' })

    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`, undefined, { as: 'grace' })).status).toBe(404)
    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`)).status).toBe(204)
    expect((await activity(1)).map((event) => event.id)).toEqual([1, kept.id])
    expect(await rows('SELECT event_id AS id FROM comment_reactions')).toEqual([{ id: kept.id }])
    expect(await notifications(reply.id)).toEqual([])
    expect((await call('DELETE', `/api/issues/1/comments/${parent.id}`)).status).toBe(404)
  })

  test('POST /api/issues/:number/comments/:id/reactions toggles your own reaction only', async () => {
    await newIssue()
    const { id } = await comment(1, 'React to me')
    const react = (emoji: string, as: string) => call('POST', `/api/issues/1/comments/${id}/reactions`, { emoji }, { as })

    expect((await react('👍', 'ada')).body).toEqual([{ emoji: '👍', userId: 'ada' }])
    expect((await react('👍', 'grace')).body).toEqual([
      { emoji: '👍', userId: 'ada' },
      { emoji: '👍', userId: 'grace' },
    ])
    expect((await react('🎉', 'ada')).body).toHaveLength(3)
    expect((await react('👍', 'ada')).body).toEqual([
      { emoji: '👍', userId: 'grace' },
      { emoji: '🎉', userId: 'ada' },
    ])
    expect((await react('👍', 'ada')).body).toHaveLength(3)

    expect((await call('POST', '/api/issues/1/comments/1/reactions', { emoji: '👍' })).status).toBe(404)
    expect((await react('👍👍', 'ada')).status).toBe(400)
  })

  test('GET /api/comments?q= finds comments and replies holding the text, newest first, for members only', async () => {
    await newIssue()
    await newIssue()
    const parent = await comment(1, 'The Cookie expires')
    await comment(2, 'cookie jar', { as: 'grace' })
    await comment(1, 'A cookie reply', { parentId: parent.id })
    await comment(2, '100% sure')
    const found = await call('GET', '/api/comments?q=%20COOKIE%20')
    expect(found.body).toEqual([
      { issueNumber: 1, body: 'A cookie reply' },
      { issueNumber: 2, body: 'cookie jar' },
      { issueNumber: 1, body: 'The Cookie expires' },
    ])
    expect((await call('GET', '/api/comments?q=0%25')).body).toEqual([{ issueNumber: 2, body: '100% sure' }])
    expect((await call('GET', '/api/comments?q=_')).body).toEqual([])
    // Past the 50 bytes D1 allows a LIKE pattern (test:workerd).
    const long = 'Ünïcödé '.repeat(20).trim()
    await comment(1, `Before ${long} after`)
    expect((await call('GET', `/api/comments?q=${encodeURIComponent(long)}`)).body).toEqual([{ issueNumber: 1, body: `Before ${long} after` }])
    expect((await call('GET', '/api/comments?q=%20')).body).toEqual([])
    expect((await call('GET', '/api/comments?q=cookie', undefined, { as: null })).status).toBe(401)
  })
})

describe('the Inbox', () => {
  test('a comment tells whoever it mentions, the author it replies to, and the assignee, each once, never the one who wrote it', async () => {
    await newIssue({ assigneeId: 'grace' })
    const question = await comment(1, 'Over to you', { as: 'alan' })
    expect(await notifications(question.id)).toEqual([{ who: 'grace', reason: 'activity' }])

    const answer = await comment(1, '@Grace Hopper and @Ada Lovelace, see this', { parentId: question.id })
    expect(await notifications(answer.id)).toEqual([
      { who: 'alan', reason: 'reply' },
      { who: 'grace', reason: 'mention' },
    ])

    const own = await comment(1, 'Note to self @Grace Hopper', { as: 'grace' })
    expect(await notifications(own.id)).toEqual([])
  })

  test('an edit tells people newly mentioned and leaves the rest as they were', async () => {
    await newIssue()
    const { id } = await comment(1, 'Plain')
    expect(await notifications(id)).toEqual([])
    await call('PATCH', `/api/issues/1/comments/${id}`, { body: '@Alan Turing, look' })
    await call('PATCH', `/api/issues/1/comments/${id}`, { body: '@Alan Turing and @Grace Hopper, look' })
    expect(await notifications(id)).toEqual([
      { who: 'alan', reason: 'mention' },
      { who: 'grace', reason: 'mention' },
    ])
  })

  test('reassigning tells the new assignee it is theirs and the old one as activity', async () => {
    await newIssue({ assigneeId: 'grace' })
    await call('PATCH', '/api/issues/1', { assigneeId: 'alan' })
    const event = (await activity(1)).at(-1)!
    expect(event).toMatchObject({ kind: 'assignee', from: 'grace', to: 'alan' })
    expect(await notifications(event.id)).toEqual([
      { who: 'alan', reason: 'assigned' },
      { who: 'grace', reason: 'activity' },
    ])

    await call('PATCH', '/api/issues/1', { assigneeId: 'ada' })
    expect(await notifications((await activity(1)).at(-1)!.id)).toEqual([{ who: 'alan', reason: 'activity' }])
  })

  test('a relation tells the assignees of both issues', async () => {
    await newIssue({ assigneeId: 'grace' })
    await newIssue({ assigneeId: 'alan' })
    await call('PUT', '/api/issues/1/relations/2', { type: 'related' })
    expect(await notifications()).toEqual([
      { who: 'grace', reason: 'assigned' },
      { who: 'alan', reason: 'assigned' },
      { who: 'grace', reason: 'activity' },
      { who: 'alan', reason: 'activity' },
    ])
  })

  test('GET /api/inbox lists your notifications newest first, with their issue and event', async () => {
    await newIssue({ title: 'Yours', assigneeId: 'ada' }, 'grace')
    await comment(1, 'Ping @Ada Lovelace', { as: 'alan' })
    await comment(1, 'Ping @Grace Hopper', { as: 'alan' })
    const { status, body } = await call('GET', '/api/inbox')
    expect(status).toBe(200)
    expect(
      body.map((entry: { reason: string; readAt: unknown; issue: unknown; event: { kind: string } }) => [
        entry.reason,
        entry.readAt,
        entry.issue,
        entry.event.kind,
      ]),
    ).toEqual([
      ['activity', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'comment'],
      ['mention', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'comment'],
      ['assigned', null, { number: 1, key: 'TCK-1', title: 'Yours', status: 'todo' }, 'created'],
    ])
  })

  test('a busy issue never pushes an unread mention out of GET /api/inbox', async () => {
    await newIssue({ title: 'Quiet' }, 'grace')
    await newIssue({ title: 'Busy', assigneeId: 'ada' }, 'grace')
    const mention = await comment(1, 'Over to you, @Ada Lovelace', { as: 'alan' })
    const many = (count: number) =>
      rows(
        `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
         INSERT INTO issue_events (issue_number, user_id, kind, body, mentions) SELECT 2, 'grace', 'comment', 'Still going', '[]' FROM n`,
      )
    type Entry = { readAt: string | null; archivedAt: string | null; issue: { number: number }; event: { id: number } }
    const inbox = async () => (await call('GET', '/api/inbox')).body as Entry[]
    await many(1000)

    let entries = await inbox()
    expect(entries.map((entry) => entry.event.id)).toEqual(entries.map((entry) => entry.event.id).sort((a, b) => b - a))
    expect(entries.length).toBeLessThanOrEqual(600)
    expect(entries.at(-1)).toMatchObject({ issue: { number: 1 }, event: { id: mention.id }, readAt: null })

    // Archived, the busy issue stays archived as a whole, and the mention stays.
    await call('PUT', '/api/inbox/archived/2')
    entries = await inbox()
    expect(entries.filter((entry) => !entry.archivedAt).map((entry) => entry.event.id)).toEqual([mention.id])
  })

  test('GET /api/inbox keeps 300 issues: the unread, then the ones not archived, then the newest', async () => {
    await rows(
      `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 310)
       INSERT INTO issues (number, title, status, priority, project_id, key_number) SELECT i, 'Issue ' || i, 'todo', 'none', 1, i FROM n`,
    )
    await rows(
      "INSERT INTO issue_events (issue_number, user_id, kind, body, mentions) SELECT number, 'grace', 'comment', 'Hi', '[\"ada\"]' FROM issues ORDER BY number",
    )
    await rows("UPDATE notifications SET read_at = '2026-12-01' WHERE event_id IN (SELECT id FROM issue_events WHERE issue_number > 2)")
    await rows(
      "UPDATE notifications SET archived_at = '2026-12-01' WHERE event_id IN (SELECT id FROM issue_events WHERE issue_number BETWEEN 5 AND 310)",
    )
    const issues = ((await call('GET', '/api/inbox')).body as { issue: { number: number } }[]).map((entry) => entry.issue.number)
    expect(issues).toHaveLength(300)
    // 1 and 2 are unread, 3 and 4 only not archived; of the rest, the 296 newest.
    expect(issues.slice(-5)).toEqual([15, 4, 3, 2, 1])
  })

  test('GET /api/inbox?today= records each open issue assigned to you that is due by then, once per due date', async () => {
    await newIssue({ title: 'Due yesterday', assigneeId: 'ada', dueDate: '2026-12-11' }, 'grace')
    await newIssue({ title: 'Due today', assigneeId: 'ada', dueDate: '2026-12-12' }, 'grace')
    await newIssue({ title: 'Due tomorrow', assigneeId: 'ada', dueDate: '2026-12-13' }, 'grace')
    await newIssue({ title: 'Done', assigneeId: 'ada', dueDate: '2026-12-01', status: 'done' }, 'grace')
    await newIssue({ title: "Grace's", assigneeId: 'grace', dueDate: '2026-12-01' })
    await newIssue({ title: 'No due date', assigneeId: 'ada' }, 'grace')
    const dueEvents = () =>
      rows("SELECT issue_number AS issue, user_id AS who, to_value AS day FROM issue_events WHERE kind = 'due' ORDER BY issue_number")

    const { body } = await call('GET', '/api/inbox?today=2026-12-12')
    expect(await dueEvents()).toEqual([
      { issue: 1, who: null, day: '2026-12-11' },
      { issue: 2, who: null, day: '2026-12-12' },
    ])
    expect(
      body
        .filter((entry: { event: { kind: string } }) => entry.event.kind === 'due')
        .map((entry: { reason: string; issue: { number: number }; event: { to: string; userId: null } }) => [
          entry.reason,
          entry.issue.number,
          entry.event.to,
          entry.event.userId,
        ]),
    ).toEqual([
      ['activity', 2, '2026-12-12', null],
      ['activity', 1, '2026-12-11', null],
    ])

    // Again, and without a day: nothing new. A new due date reached is recorded again.
    await call('GET', '/api/inbox?today=2026-12-12')
    await call('GET', '/api/inbox')
    expect(await dueEvents()).toHaveLength(2)
    await call('PATCH', '/api/issues/3', { dueDate: '2026-12-12' })
    await call('PATCH', '/api/issues/1', { dueDate: '2026-12-12' })
    await call('GET', '/api/inbox?today=2026-12-12')
    expect((await dueEvents()).map(({ issue, day }) => [issue, day])).toEqual([
      [1, '2026-12-11'],
      [1, '2026-12-12'],
      [2, '2026-12-12'],
      [3, '2026-12-12'],
    ])
    expect(await call('GET', '/api/inbox?today=2026-02-30')).toMatchObject({ status: 400, body: { error: 'today must be a date like 2026-12-31' } })
  })

  test("PATCH /api/inbox marks your notifications on those issues read or unread, and no one else's", async () => {
    await newIssue({ assigneeId: 'ada' }, 'grace')
    await newIssue({ assigneeId: 'ada' }, 'grace')
    await rows("UPDATE issues SET assignee_id = 'grace'")
    await comment(1, 'For both @Ada Lovelace', { as: 'alan' })
    const readAt = async () => rows('SELECT user_id AS who, event_id AS event, read_at IS NOT NULL AS read FROM notifications ORDER BY id')

    expect((await call('PATCH', '/api/inbox', { issues: [1], read: true })).status).toBe(204)
    expect(await readAt()).toEqual([
      { who: 'ada', event: 1, read: 1 },
      { who: 'ada', event: 2, read: 0 },
      { who: 'ada', event: 3, read: 1 },
      { who: 'grace', event: 3, read: 0 },
    ])
    await call('PATCH', '/api/inbox', { issues: [1, 2], read: false })
    expect((await readAt()).every((row) => row.read === 0)).toBe(true)
    expect((await call('PATCH', '/api/inbox', { issues: [], read: true })).status).toBe(400)
  })

  test('PUT /api/inbox/archived/:number archives your notifications on that issue and marks them read; a new one comes back unarchived', async () => {
    await newIssue({ assigneeId: 'ada' }, 'grace')
    await rows("UPDATE issues SET assignee_id = 'grace'")
    await comment(1, 'For both @Ada Lovelace', { as: 'alan' })
    const state = async () =>
      rows(
        'SELECT user_id AS who, event_id AS event, read_at IS NOT NULL AS read, archived_at IS NOT NULL AS archived FROM notifications ORDER BY id',
      )

    expect((await call('PUT', '/api/inbox/archived/1')).status).toBe(204)
    expect(await state()).toEqual([
      { who: 'ada', event: 1, read: 1, archived: 1 },
      { who: 'ada', event: 2, read: 1, archived: 1 },
      { who: 'grace', event: 2, read: 0, archived: 0 },
    ])
    expect((await call('GET', '/api/inbox')).body).toMatchObject([{ archivedAt: expect.any(String) }, { archivedAt: expect.any(String) }])

    await comment(1, 'Again @Ada Lovelace', { as: 'alan' })
    expect(await state()).toContainEqual({ who: 'ada', event: 3, read: 0, archived: 0 })

    expect((await call('DELETE', '/api/inbox/archived/1')).status).toBe(204)
    expect((await state()).filter((row) => row.who === 'ada')).toEqual([
      { who: 'ada', event: 1, read: 1, archived: 0 },
      { who: 'ada', event: 2, read: 1, archived: 0 },
      { who: 'ada', event: 3, read: 0, archived: 0 },
    ])
  })
})
