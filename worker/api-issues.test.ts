// Issues: creating, changing, relations and activity, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, rows, notifications, newIssue, comment, activity } from './api-harness'

describe('issues', () => {
  test('POST /api/issues records its creation and tells the assignee', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red')")
    const issue = await newIssue({ assigneeId: 'grace', labels: ['Bug'] })
    expect(issue).toMatchObject({ number: 1, labels: ['Bug'], documents: [], assigneeId: 'grace' })
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created'])
    expect(await notifications()).toEqual([{ who: 'grace', reason: 'assigned' }])

    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', assigneeId: 'nobody' })).status).toBe(400)
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', labels: ['Nope'] })).status).toBe(400)
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', parentNumber: 99 })).status).toBe(400)
  })

  test('GET /api/issues lists every issue with the labels and the people, agents marked', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red')")
    await rows("INSERT INTO users (id, email, name, is_agent) VALUES ('claude', 'claude@agents.invalid', 'Claude', 1)")
    await newIssue({ title: 'First' })
    await newIssue({ title: 'Second', parentNumber: 1 })
    const { status, body } = await call('GET', '/api/issues')
    expect(status).toBe(200)
    expect(body.issues.map((issue: { title: string; parentNumber: number | null }) => [issue.title, issue.parentNumber])).toEqual([
      ['First', null],
      ['Second', 1],
    ])
    expect(body.labels).toEqual([{ name: 'Bug', color: 'red' }])
    expect(body.projects).toEqual([{ id: 1, name: 'Tack', key: 'TCK', archived: false, formerKeys: [] }])
    expect(body.users).toEqual([
      { id: 'ada', name: 'Ada Lovelace', avatarUrl: null, agent: false },
      { id: 'alan', name: 'Alan Turing', avatarUrl: null, agent: false },
      { id: 'claude', name: 'Claude', avatarUrl: null, agent: true },
      { id: 'grace', name: 'Grace Hopper', avatarUrl: null, agent: false },
    ])
  })

  test('GET /api/issues/:number reads one issue as the list has it', async () => {
    await newIssue({ title: 'First' })
    await newIssue({ title: 'Second', parentNumber: 1 })
    const { status, body } = await call('GET', '/api/issues/2')
    expect(status).toBe(200)
    expect(body).toEqual((await call('GET', '/api/issues')).body.issues[1])
    expect(body).toMatchObject({ number: 2, key: 'TCK-2', title: 'Second', parentNumber: 1 })
    expect(await call('GET', '/api/issues/99')).toMatchObject({ status: 404, body: { error: 'No such issue' } })
    expect((await call('GET', '/api/issues/1', undefined, { as: null })).status).toBe(401)
  })

  test('PATCH /api/issues/:number records each change once, a label change as both sorted lists', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('API', 'blue'), ('UI', 'green')")
    await newIssue({ labels: ['UI'] })
    const patch = (body: unknown) => call('PATCH', '/api/issues/1', body)

    expect((await patch({ status: 'done', labels: ['Bug', 'API', 'UI'] })).body).toMatchObject({ status: 'done', labels: ['API', 'Bug', 'UI'] })
    expect((await patch({ status: 'done', labels: ['UI', 'Bug', 'API'] })).status).toBe(200)
    expect((await patch({ labels: [] })).body.labels).toEqual([])
    expect((await activity(1)).map(({ kind, from, to }) => [kind, from, to])).toEqual([
      ['created', null, null],
      ['status', 'todo', 'done'],
      ['labels', ['UI'], ['API', 'Bug', 'UI']],
      ['labels', ['API', 'Bug', 'UI'], []],
    ])

    expect((await patch({ labels: ['Nope'] })).status).toBe(400)
    expect((await patch({ parentNumber: 1 })).status).toBe(400)
    expect((await call('PATCH', '/api/issues/99', { status: 'done' })).status).toBe(404)
  })

  test('a due date is set on a new issue, changed and cleared by PATCH, each change recorded once', async () => {
    const { number } = await newIssue({ dueDate: '2028-02-29' })
    expect((await call('GET', '/api/issues')).body.issues[0]).toMatchObject({ number, dueDate: '2028-02-29' })
    expect((await call('PATCH', `/api/issues/${number}`, { dueDate: '2028-03-01' })).body).toMatchObject({ dueDate: '2028-03-01' })
    await call('PATCH', `/api/issues/${number}`, { dueDate: '2028-03-01' })
    expect((await call('PATCH', `/api/issues/${number}`, { dueDate: null })).body).toMatchObject({ dueDate: null })
    expect((await activity(number)).filter((event) => event.kind === 'due-date').map(({ from, to }) => [from, to])).toEqual([
      ['2028-02-29', '2028-03-01'],
      ['2028-03-01', null],
    ])
    expect((await newIssue()).dueDate).toBeNull()
    expect(await call('PATCH', `/api/issues/${number}`, { dueDate: '2026-02-30' })).toMatchObject({
      status: 400,
      body: { error: 'dueDate must be a date like 2026-12-31, or null' },
    })
  })

  test('a new issue goes above every other, and PATCH sortOrder moves one without counting as an edit', async () => {
    const order = async () =>
      ((await call('GET', '/api/issues')).body.issues as { number: number; sortOrder: number }[])
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((issue) => issue.number)
    const first = await newIssue()
    const second = await newIssue()
    expect(await order()).toEqual([second.number, first.number])
    expect((await newIssue({ sortOrder: -0.5 })).number).toBe(3)
    expect(await order()).toEqual([second.number, 3, first.number])

    const edited = async () => (await rows('SELECT updated_at AS at FROM issues WHERE number = ?', first.number))[0]!.at
    const before = await edited()
    expect((await call('PATCH', `/api/issues/${first.number}`, { sortOrder: -10.5 })).body).toMatchObject({ sortOrder: -10.5 })
    expect(await order()).toEqual([first.number, second.number, 3])
    expect(await edited()).toBe(before)
    expect((await activity(first.number)).map((event) => event.kind)).toEqual(['created'])

    // Moved into another group: its value changes too, and that is an edit.
    expect((await call('PATCH', `/api/issues/${first.number}`, { status: 'done', sortOrder: 1.5 })).body).toMatchObject({
      status: 'done',
      sortOrder: 1.5,
    })
    expect((await activity(first.number)).map((event) => event.kind)).toEqual(['created', 'status'])
    expect(await call('PATCH', `/api/issues/${first.number}`, { sortOrder: null })).toMatchObject({
      status: 400,
      body: { error: 'sortOrder must be a number' },
    })
  })

  test('PATCH /api/issues/:number links documents', async () => {
    const document = (await call('POST', '/api/documents', { title: 'Spec' })).body as { id: number }
    await newIssue()
    expect((await call('PATCH', '/api/issues/1', { documents: [document.id] })).body.documents).toEqual([document.id])
    expect((await call('PATCH', '/api/issues/1', { documents: [999] })).status).toBe(400)
  })

  test('PUT and DELETE /api/issues/:number/relations/:other set and remove a relation, recorded on both issues', async () => {
    await newIssue()
    await newIssue()
    const set = await call('PUT', '/api/issues/1/relations/2', { type: 'blocked-by' })
    expect(set.status).toBe(200)
    expect(set.body.map((issue: { relations: unknown }) => issue.relations)).toEqual([
      [{ type: 'blocked-by', number: 2 }],
      [{ type: 'blocks', number: 1 }],
    ])
    expect((await call('PUT', '/api/issues/1/relations/2', { type: 'blocked-by' })).status).toBe(200)

    const removed = await call('DELETE', '/api/issues/2/relations/1')
    expect(removed.body.map((issue: { relations: unknown }) => issue.relations)).toEqual([[], []])
    expect((await activity(1)).filter((event) => event.kind === 'relation').map(({ from, to }) => [from, to])).toEqual([
      [null, { type: 'blocked-by', number: 2 }],
      [{ type: 'blocked-by', number: 2 }, null],
    ])
    expect((await activity(2)).filter((event) => event.kind === 'relation').map(({ from, to }) => [from, to])).toEqual([
      [null, { type: 'blocks', number: 1 }],
      [{ type: 'blocks', number: 1 }, null],
    ])

    expect((await call('PUT', '/api/issues/1/relations/1', { type: 'related' })).status).toBe(400)
    expect((await call('PUT', '/api/issues/1/relations/9', { type: 'related' })).status).toBe(404)
  })

  test("GET /api/issues/:number/activity is the issue's events, oldest first", async () => {
    await newIssue()
    await newIssue()
    await comment(1, 'Hello')
    await call('PATCH', '/api/issues/1', { priority: 'high' })
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created', 'comment', 'priority'])
    expect((await activity(2)).map((event) => event.kind)).toEqual(['created'])
  })
})
