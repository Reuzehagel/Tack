// Issues: creating, changing, relations and activity, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { heldParts } from './issue-parts'
import { call, rows, notifications, newIssue, comment, activity, pauseAt } from './api-harness'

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

  test('GET /api/issues with the parts a tab holds sends only the parts that changed', async () => {
    await newIssue({ title: 'First' })
    await newIssue({ title: 'Second' })
    const { issues, ...lists } = (await call('GET', '/api/issues')).body
    const first = (await call('GET', '/api/issues', undefined, { parts: 'none' })).body
    expect(first).toEqual({ ...lists, parts: [{ id: 0, version: expect.any(String), issues }] })

    const parts = heldParts(first.parts)
    expect((await call('GET', '/api/issues', undefined, { parts })).body.parts).toEqual([{ id: 0, version: first.parts[0].version }])
    // A relation is on both issues and in neither one's row.
    await call('PUT', '/api/issues/1/relations/2', { type: 'blocks' })
    const [part] = (await call('GET', '/api/issues', undefined, { parts })).body.parts
    expect(part.issues.map((issue: { relations: unknown }) => issue.relations)).toEqual([
      [{ type: 'blocks', number: 2 }],
      [{ type: 'blocked-by', number: 1 }],
    ])
  })

  test('GET /api/issues sends a part again to a tab that has it from a Worker that says something else of an issue', async () => {
    await newIssue()
    const [part] = (await call('GET', '/api/issues', undefined, { parts: 'none' })).body.parts
    const random = part.version.slice(-12)
    expect(part.version).toMatch(new RegExp(`^[0-9a-z]{4}${random}$`))
    // The same row's version under another shape, and a version as Workers before migration 0044 made them, of the content.
    for (const version of [`zzzz${random}`, '412-1x9k2abcde']) {
      expect((await call('GET', '/api/issues', undefined, { parts: `0:${version}` })).body.parts).toEqual([part])
    }
  })

  test("an issue's relations come in the order they were made, in the list, in a part and on their own", async () => {
    for (let number = 1; number <= 4; number++) await newIssue()
    for (const [from, to] of [
      [4, 2],
      [2, 3],
      [1, 2],
    ])
      await call('PUT', `/api/issues/${from}/relations/${to}`, { type: 'blocks' })
    const { issues } = (await call('GET', '/api/issues')).body
    const [part] = (await call('GET', '/api/issues', undefined, { parts: '0:old' })).body.parts
    const { body: issue } = await call('GET', '/api/issues/2')
    for (const { relations } of [issues[1], part.issues[1], issue]) {
      expect(relations.map((relation: { number: number }) => relation.number)).toEqual([4, 3, 1])
    }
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

  test('PATCH /api/issues/:number edits one passage and adds or removes single labels on what is saved', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('API', 'blue'), ('UI', 'green')")
    await newIssue({ description: 'one two aaa\u00A0 \n', labels: ['UI'] })
    const patch = (body: unknown) => call('PATCH', '/api/issues/1', body)

    // Sent together, as two agents might: each applies to what is saved, so both survive.
    await Promise.all([patch({ edit: { old: 'one', new: '1' } }), patch({ edit: { old: 'two', new: '2' } })])
    await Promise.all([patch({ addLabels: ['Bug'] }), patch({ addLabels: ['API', 'UI'], removeLabels: ['UI'] })])
    // A paragraph goes after the text with JavaScript's whitespace trimmed off its end.
    expect((await patch({ edit: { new: 'end' }, status: 'done' })).body).toMatchObject({
      description: '1 2 aaa\n\nend',
      labels: ['API', 'Bug'],
      status: 'done',
    })
    // One labels event each, whichever landed first; the later one starts from the earlier one's set.
    const [first, second, more] = (await activity(1)).filter((event) => event.kind === 'labels')
    expect([first!.from, second!.to, more]).toEqual([['UI'], ['API', 'Bug'], undefined])
    expect(second!.from).toEqual(first!.to)

    // A refused edit changes nothing else in the patch.
    for (const [edit, error] of [
      [{ old: 'nowhere', new: 'x' }, "edit.old doesn't occur in the text"],
      [{ old: 'aa', new: 'x' }, 'edit.old occurs more than once; include more of the text around it'],
      [{ new: 'x'.repeat(10_000) }, 'description must be at most 10000 characters'],
    ] as const)
      expect(await patch({ edit, status: 'todo' })).toMatchObject({ status: 400, body: { error } })
    expect((await call('GET', '/api/issues/1')).body).toMatchObject({ description: '1 2 aaa\n\nend', status: 'done' })
    expect((await patch({ addLabels: ['Nope'] })).status).toBe(400)
    expect((await call('PATCH', '/api/issues/99', { edit: { new: 'x' } })).status).toBe(404)

    await newIssue({ description: ' \n ' })
    expect((await call('PATCH', '/api/issues/2', { edit: { new: 'first' } })).body.description).toBe('first')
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

  test('two issues made each other’s parent at once never loop (TCK-220)', async () => {
    await newIssue()
    await newIssue()
    const pause = pauseAt(/^UPDATE issues SET parent_number/)
    const late = call('PATCH', '/api/issues/1', { parentNumber: 2 })
    await pause.reached
    expect((await call('PATCH', '/api/issues/2', { parentNumber: 1 })).status).toBe(200)
    pause.release()
    expect(await late).toMatchObject({ status: 400, body: { error: "parentNumber can't be the issue itself or one of its sub-issues" } })
    expect(await rows('SELECT number, parent_number AS parent FROM issues ORDER BY number')).toEqual([
      { number: 1, parent: null },
      { number: 2, parent: 1 },
    ])
    expect((await activity(1)).map((event) => event.kind)).toEqual(['created'])
  })

  test('added labels count with those the issue has, up to 20, and one already over can still lose some (TCK-225)', async () => {
    const names = Array.from({ length: 25 }, (_, index) => `L${String(index).padStart(2, '0')}`)
    for (const name of names) await call('POST', '/api/labels', { name })
    await newIssue({ labels: names.slice(0, 15) })
    const add = (addLabels: string[], removeLabels?: string[]) => call('PATCH', '/api/issues/1', { addLabels, removeLabels })
    expect(await add(names.slice(15))).toMatchObject({ status: 400, body: { error: 'An issue can have up to 20 labels' } })
    const pause = pauseAt(/^INSERT OR IGNORE INTO issue_labels/)
    const late = add(names.slice(18, 23))
    await pause.reached
    expect((await add(names.slice(13, 18))).status).toBe(200)
    pause.release()
    expect((await late).status).toBe(400)
    expect((await add(names.slice(18, 21), ['L00'])).body.labels).toHaveLength(20)

    for (const name of names) await rows('INSERT OR IGNORE INTO issue_labels (issue_number, label_name) VALUES (1, ?)', name)
    expect((await add(['L01'], ['L00'])).body.labels).toHaveLength(24)
    expect((await call('PATCH', '/api/issues/1', { title: 'Renamed' })).status).toBe(200)
  })

  test('a title that starts with a NUL character is refused (TCK-226)', async () => {
    const error = "title can't start with a NUL character"
    const fields = { title: '\0x', status: 'todo', priority: 'none' }
    expect(await call('POST', '/api/issues', fields)).toMatchObject({ status: 400, body: { error } })
    await newIssue()
    expect(await call('PATCH', '/api/issues/1', { title: ' \0x' })).toMatchObject({ status: 400, body: { error } })
  })
})
