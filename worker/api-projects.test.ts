// Projects and labels, against a real local D1 (worker/api-harness.ts).
import { describe, expect, test } from 'vitest'
import { call, rows, notifications, newIssue, pauseAt } from './api-harness'

describe('projects and labels', () => {
  test('POST /api/projects adds a project, and refuses a key twice', async () => {
    expect(await call('POST', '/api/projects', { name: ' Website ', key: 'web' })).toMatchObject({
      status: 201,
      body: { id: 2, name: 'Website', key: 'WEB' },
    })
    expect((await call('POST', '/api/projects', { name: 'Another', key: 'WEB' })).status).toBe(409)
    expect((await call('POST', '/api/projects', { name: 'Website', key: 'W' })).status).toBe(400)
  })

  test('DELETE /api/projects/:id deletes only a project with no issues, and never the last open one', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ projectId: 2 })
    expect(await call('DELETE', '/api/projects/2')).toMatchObject({
      status: 409,
      body: { error: 'Only a project with no issues can be deleted; archive it instead' },
    })
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    expect((await call('DELETE', '/api/projects/2')).status).toBe(204)
    expect((await call('GET', '/api/issues')).body.projects.map((project: { key: string }) => project.key)).toEqual(['TCK'])
    expect((await call('DELETE', '/api/projects/2')).status).toBe(404)
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    await rows('DELETE FROM issues')
    expect(await call('DELETE', '/api/projects/1')).toMatchObject({ status: 409, body: { error: "The last open project can't be deleted" } })
  })

  test('PATCH /api/projects/:id renames a project, and refuses a bad body or a missing project', async () => {
    await newIssue()
    expect(await call('PATCH', '/api/projects/1', { name: ' Tack app ' })).toMatchObject({
      status: 200,
      body: { id: 1, name: 'Tack app', key: 'TCK', archived: false },
    })
    expect((await call('GET', '/api/issues')).body.issues[0].key).toBe('TCK-1')
    expect(await call('PATCH', '/api/projects/1', { archived: null })).toMatchObject({
      status: 400,
      body: { error: 'archived must be true or false' },
    })
    expect((await call('PATCH', '/api/projects/1', { id: 2 })).status).toBe(400)
    expect((await call('PATCH', '/api/projects/9', { name: 'x' })).status).toBe(404)
  })

  test("a new key renames the project's issues' keys, and the old keys keep finding them", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ projectId: 2 })
    await newIssue({ projectId: 2 })
    expect((await call('PATCH', '/api/projects/2', { key: 'site' })).body).toMatchObject({ key: 'SITE', formerKeys: ['WEB'] })
    const keys = async () =>
      (await call('GET', '/api/issues')).body.issues.map((issue: { key: string; formerKeys: string[] }) => [issue.key, [...issue.formerKeys].sort()])
    expect(await keys()).toEqual([
      ['SITE-1', ['WEB-1']],
      ['SITE-2', ['WEB-2']],
    ])
    // Numbering goes on where it was.
    expect((await newIssue({ projectId: 2 })).key).toBe('SITE-3')
    // Another project can't take the old key; this one can take it back, and its keys stop being former keys.
    expect((await call('POST', '/api/projects', { name: 'Web', key: 'WEB' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/1', { key: 'WEB' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/1', { key: 'SITE' })).status).toBe(409)
    expect((await call('PATCH', '/api/projects/2', { key: 'WEB' })).body).toMatchObject({ key: 'WEB', formerKeys: ['SITE'] })
    expect(await keys()).toEqual([
      ['WEB-1', ['SITE-1']],
      ['WEB-2', ['SITE-2']],
      ['WEB-3', ['SITE-3']],
    ])
    // The same key again changes nothing.
    expect((await call('PATCH', '/api/projects/2', { key: 'WEB' })).body).toMatchObject({ key: 'WEB', formerKeys: ['SITE'] })
  })

  test('an archived project takes no issue without a project id, and the last open one stays open', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    expect((await call('PATCH', '/api/projects/1', { archived: true })).body).toMatchObject({ archived: true })
    expect(await newIssue()).toMatchObject({ projectId: 2, key: 'WEB-1' })
    expect(await call('PATCH', '/api/projects/2', { archived: true })).toMatchObject({
      status: 409,
      body: { error: "The last open project can't be archived" },
    })
    // It can still be renamed or unarchived.
    expect((await call('PATCH', '/api/projects/1', { name: 'Old Tack' })).body).toMatchObject({ name: 'Old Tack', archived: true })
    expect((await call('PATCH', '/api/projects/1', { archived: false })).body).toMatchObject({ archived: false })
    expect((await call('PATCH', '/api/projects/2', { archived: true })).status).toBe(200)
  })

  test("a deleted project's key stays taken while an issue's old key uses it, and is free again otherwise", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await call('POST', '/api/projects', { name: 'Scratch', key: 'TMP' })
    await newIssue({ projectId: 2 })
    await call('PATCH', '/api/issues/1', { projectId: 1 })
    await call('DELETE', '/api/projects/2')
    await call('DELETE', '/api/projects/3')
    // WEB-1 still opens the issue that moved to TCK, so no new project may number its own WEB-1.
    expect(await call('POST', '/api/projects', { name: 'Web again', key: 'WEB' })).toMatchObject({
      status: 409,
      body: { error: 'The key WEB is taken: another project has it or once had it' },
    })
    expect((await call('POST', '/api/projects', { name: 'Scratch again', key: 'TMP' })).status).toBe(201)
    // A key that starts another key's letters isn't taken by it.
    expect((await call('POST', '/api/projects', { name: 'We', key: 'WE' })).status).toBe(201)
  })

  test("an issue's key counts in its project, and a move keeps the old key finding it", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    expect(await newIssue()).toMatchObject({ number: 1, projectId: 1, key: 'TCK-1' })
    expect(await newIssue({ projectId: 2 })).toMatchObject({ number: 2, projectId: 2, key: 'WEB-1' })
    expect(await newIssue({ projectId: 2 })).toMatchObject({ number: 3, key: 'WEB-2' })
    expect((await call('POST', '/api/issues', { title: 'x', status: 'todo', priority: 'none', projectId: 9 })).status).toBe(400)

    // TCK-1 moves to WEB as WEB-3 (WEB-1 and WEB-2 are taken), and back to TCK as TCK-2: numbers are never reused.
    expect((await call('PATCH', '/api/issues/1', { projectId: 2 })).body).toMatchObject({ projectId: 2, key: 'WEB-3', formerKeys: ['TCK-1'] })
    expect((await call('PATCH', '/api/issues/1', { projectId: 2, priority: 'high' })).body).toMatchObject({ key: 'WEB-3', priority: 'high' })
    expect((await call('PATCH', '/api/issues/1', { projectId: 1 })).body).toMatchObject({ key: 'TCK-2', formerKeys: ['TCK-1', 'WEB-3'] })
    expect((await newIssue()).key).toBe('TCK-3')
    expect((await call('PATCH', '/api/issues/1', { projectId: 9 })).status).toBe(400)
    expect((await call('PATCH', '/api/issues/99', { projectId: 2 })).status).toBe(404)
  })

  test('a move is recorded in the activity with both project ids, and staying put records nothing', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await newIssue({ assigneeId: 'grace' })
    await call('PATCH', '/api/issues/1', { projectId: 2 })
    await call('PATCH', '/api/issues/1', { projectId: 2 })
    const { body } = await call('GET', '/api/issues/1/activity')
    expect(body.filter((event: { kind: string }) => event.kind === 'project')).toMatchObject([{ userId: 'ada', from: 1, to: 2 }])
    // The assignee hears about it, as about any other change.
    expect(await notifications(body.at(-1).id)).toEqual([{ who: 'grace', reason: 'activity' }])
  })

  test('POST /api/labels takes the least-used color, and refuses a name in any case twice', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange')")
    expect(await call('POST', '/api/labels', { name: 'API' })).toMatchObject({ status: 201, body: { name: 'API', color: 'green' } })
    expect(await call('POST', '/api/labels', { name: 'Docs', color: 'red' })).toMatchObject({ status: 201, body: { color: 'red' } })
    expect((await call('POST', '/api/labels', { name: 'bug' })).status).toBe(409)
  })

  test('PATCH /api/labels/:name renames a label on its issues too, and changes its color', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange'), ('A/B', 'gray')")
    await newIssue({ labels: ['Bug', 'UI'] })
    await newIssue({ labels: ['Bug'] })
    expect(await call('PATCH', '/api/labels/Bug', { name: ' Defect ' })).toMatchObject({ status: 200, body: { name: 'Defect', color: 'red' } })
    expect(await rows('SELECT issue_number, label_name FROM issue_labels ORDER BY issue_number, label_name')).toEqual([
      { issue_number: 1, label_name: 'Defect' },
      { issue_number: 1, label_name: 'UI' },
      { issue_number: 2, label_name: 'Defect' },
    ])
    expect(await call('PATCH', '/api/labels/Defect', { color: 'blue' })).toMatchObject({ status: 200, body: { name: 'Defect', color: 'blue' } })
    // A case-only rename is the same label; a name another label has, in any case, is taken.
    expect(await call('PATCH', '/api/labels/Defect', { name: 'DEFECT', color: 'green' })).toMatchObject({
      status: 200,
      body: { name: 'DEFECT', color: 'green' },
    })
    expect((await call('PATCH', '/api/labels/DEFECT', { name: 'ui' })).status).toBe(409)
    expect(await call('PATCH', `/api/labels/${encodeURIComponent('A/B')}`, { name: 'AB' })).toMatchObject({ status: 200, body: { name: 'AB' } })
    expect((await call('GET', '/api/issues')).body.labels).toEqual([
      { name: 'AB', color: 'gray' },
      { name: 'DEFECT', color: 'green' },
      { name: 'UI', color: 'orange' },
    ])
    expect((await call('PATCH', '/api/labels/Nope', { color: 'red' })).status).toBe(404)
    expect((await call('PATCH', '/api/labels/%E0', { color: 'red' })).status).toBe(404)
    expect((await call('PATCH', '/api/labels/UI', { color: 'pink' })).status).toBe(400)
    expect((await call('PATCH', '/api/labels/UI', {})).status).toBe(400)
  })

  test('DELETE /api/labels/:name deletes a label and takes it off its issues', async () => {
    await rows("INSERT INTO labels (name, color) VALUES ('Bug', 'red'), ('UI', 'orange')")
    await newIssue({ labels: ['Bug', 'UI'] })
    expect((await call('DELETE', '/api/labels/Bug')).status).toBe(204)
    expect(await rows('SELECT label_name FROM issue_labels')).toEqual([{ label_name: 'UI' }])
    expect((await call('GET', '/api/issues')).body.labels).toEqual([{ name: 'UI', color: 'orange' }])
    expect((await call('DELETE', '/api/labels/Bug')).status).toBe(404)
  })

  test('of two labels or projects made at once under one name or key, one is refused (TCK-220)', async () => {
    const label = pauseAt(/^INSERT INTO labels/)
    const lateLabel = call('POST', '/api/labels', { name: 'bug' })
    await label.reached
    expect((await call('POST', '/api/labels', { name: 'Bug' })).status).toBe(201)
    label.release()
    expect(await lateLabel).toMatchObject({ status: 409, body: { error: "There's already a label called bug" } })

    await call('POST', '/api/labels', { name: 'Old' })
    const rename = pauseAt(/^INSERT INTO labels/)
    const lateRename = call('PATCH', '/api/labels/Old', { name: 'First' })
    await rename.reached
    expect((await call('PATCH', '/api/labels/Old', { name: 'Second' })).status).toBe(200)
    rename.release()
    expect((await lateRename).status).toBe(404)
    expect(await rows('SELECT name FROM labels ORDER BY name')).toEqual([{ name: 'Bug' }, { name: 'Second' }])

    const project = pauseAt(/^INSERT INTO projects/)
    const lateProject = call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await project.reached
    expect((await call('POST', '/api/projects', { name: 'Web', key: 'web' })).status).toBe(201)
    project.release()
    expect((await lateProject).status).toBe(409)
  })

  test('two rekeys at once keep every key the project had finding it', async () => {
    const pause = pauseAt(/^UPDATE projects SET name/)
    const late = call('PATCH', '/api/projects/1', { key: 'AAA' })
    await pause.reached
    await call('PATCH', '/api/projects/1', { key: 'BBB' })
    pause.release()
    expect((await late).body).toMatchObject({ key: 'AAA', formerKeys: ['TCK', 'BBB'] })
  })

  test('the last two open projects archived or deleted at once: one stays open (TCK-265)', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    for (const statement of [/^UPDATE projects SET name/, /^DELETE FROM projects/]) {
      const pause = pauseAt(statement)
      const late = statement.source.includes('DELETE') ? call('DELETE', '/api/projects/1') : call('PATCH', '/api/projects/1', { archived: true })
      await pause.reached
      expect((await call('PATCH', '/api/projects/2', { archived: true })).status).toBe(200)
      pause.release()
      expect((await late).status).toBe(409)
      await call('PATCH', '/api/projects/2', { archived: false })
    }
    expect((await call('GET', '/api/issues')).body.projects).toHaveLength(2)
  })

  test('labels are listed as the app sorts them, and a name in any case counts, accents too (TCK-267)', async () => {
    for (const name of ['Zed', 'apple', 'Émile']) await call('POST', '/api/labels', { name })
    expect((await call('GET', '/api/issues')).body.labels.map((label: { name: string }) => label.name)).toEqual(['apple', 'Émile', 'Zed'])
    for (const name of ['émile', 'E\u0301MILE']) expect((await call('POST', '/api/labels', { name })).status).toBe(409)
    expect((await call('PATCH', '/api/labels/Zed', { name: 'ÉMILE' })).status).toBe(409)
    // Its own name in another case is no clash; labels that clashed before the check can still be renamed.
    expect((await call('PATCH', `/api/labels/${encodeURIComponent('Émile')}`, { name: 'émile' })).status).toBe(200)
    await rows("INSERT INTO labels (name) VALUES ('ZED')")
    expect((await call('PATCH', '/api/labels/ZED', { color: 'red' })).status).toBe(200)
    expect((await call('PATCH', '/api/labels/ZED', { name: 'Zoo' })).status).toBe(200)
  })

  test('a label can’t be named . or .., which no address could reach (TCK-221)', async () => {
    await call('POST', '/api/labels', { name: 'Bug' })
    for (const name of ['.', ' .. ']) {
      expect((await call('POST', '/api/labels', { name })).status).toBe(400)
      expect((await call('PATCH', '/api/labels/Bug', { name })).status).toBe(400)
    }
    expect((await call('POST', '/api/labels', { name: '...' })).status).toBe(201)
    expect((await call('DELETE', '/api/labels/...')).status).toBe(204)
  })
})
