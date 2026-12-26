// The MCP server's issue tools, driven by a real MCP client: issues, comments, questions, relations and the inbox.
import { describe, expect, test } from 'vitest'
import { activity, call, comment, env, newIssue, notifications, pauseAt } from './api-harness'
import { connect } from './api-mcp-client'

describe('MCP', () => {
  test('the agent creates, changes and comments on issues under its own name, and people are told', async () => {
    const tool = await connect()
    await call('POST', '/api/labels', { name: 'Bug' })
    const created = await tool('create_issue', { title: 'Fix login', labels: ['bug'], assignee: 'ada' })
    expect(created).toMatchObject({ key: 'TCK-1', status: 'todo', assignee: 'Ada Lovelace', labels: ['Bug'] })
    expect(created).not.toHaveProperty('priority')

    const updated = await tool('update_issue', { key: 'tck-1', status: 'in-progress', priority: 'high', dueDate: '2026-12-31' })
    expect(updated).toMatchObject({ status: 'in-progress', priority: 'high', dueDate: '2026-12-31' })
    const { id } = await tool('comment', { key: 'TCK-1', body: 'On it, @Ada Lovelace' })

    const events = await activity(1)
    expect(events.map((event) => [event.kind, (event as { userId?: string }).userId])).toEqual([
      ['created', 'claude'],
      ['status', 'claude'],
      ['priority', 'claude'],
      ['due-date', 'claude'],
      ['comment', 'claude'],
    ])
    expect(await notifications(id)).toEqual([{ who: 'ada', reason: 'mention' }])

    const issue = await tool('get_issue', { key: 'TCK-1' })
    expect(issue).toMatchObject({ project: 'TCK', description: '' })
    for (const empty of ['relations', 'subIssues', 'documents', 'pullRequests', 'commits', 'questions']) expect(issue).not.toHaveProperty(empty)
    expect(issue.activity.at(-1)).toMatchObject({ kind: 'comment', by: 'Claude', body: 'On it, @Ada Lovelace' })

    const { activity: left, ...rest } = issue
    expect(left).toHaveLength(1)
    const kinds = async (args: object) => (await tool('get_issue', { key: 'TCK-1', ...args })).activity.map((event: { kind: string }) => event.kind)
    expect(await kinds({ changes: true })).toEqual(['created', 'status', 'priority', 'due-date', 'comment'])
    expect(await kinds({ changes: true, activity: false })).toEqual(['created', 'status', 'priority', 'due-date'])
    expect(await tool('get_issue', { key: 'TCK-1', activity: false })).toEqual(rest)
  })

  test('ask asks a person, questions and get_issue show the answer, and agents are never asked', async () => {
    const tool = await connect()
    await newIssue()
    const options = [
      { label: 'Approve', reason: 'The law reads right' },
      { label: 'Change', reason: 'Something is off' },
    ]
    const asked = await tool('ask', { key: 'tck-1', question: 'Approve the law?', options, askedOf: 'grace' })
    expect(asked).toEqual({ id: 2, url: 'https://tack.test/issues/tck-1#comment-2' })
    expect(await notifications(asked.id)).toEqual([{ who: 'grace', reason: 'mention' }])
    expect(await tool('ask', { key: 'TCK-1', question: 'Me?', options, askedOf: 'Claude' })).toEqual({
      error: 'Only people can be asked, not agents',
    })

    const open = {
      id: 2,
      issue: 'TCK-1',
      question: 'Approve the law?',
      askedBy: 'Claude',
      askedOf: 'Grace Hopper',
      options,
      blocking: true,
      answer: null,
    }
    expect(await tool('questions', { askedByMe: true })).toEqual([open])
    await call('POST', `/api/issues/1/questions/${asked.id}/answer`, { option: 1 }, { as: 'grace' })
    expect(await tool('questions')).toEqual([])
    const answered = { ...open, answer: { option: 1, label: 'Change', body: 'Change', at: expect.any(String) } }
    expect(await tool('questions', { key: 'TCK-1', includeClosed: true })).toEqual([answered])
    expect((await tool('get_issue', { key: 'TCK-1', activity: false })).questions).toEqual([answered])
  })

  test('list_issues filters, and leaves closed issues out unless asked', async () => {
    const tool = await connect()
    await newIssue({ title: 'Open one', description: 'about the login page', assigneeId: 'claude' })
    await newIssue({ title: 'Closed one', status: 'done' })
    expect((await tool('list_issues')).issues.map((issue: { title: string }) => issue.title)).toEqual(['Open one'])
    expect((await tool('list_issues', { includeClosed: true })).total).toBe(2)
    expect((await tool('list_issues', { assignee: 'me', query: 'LOGIN page' })).total).toBe(1)
    expect((await tool('list_issues', { assignee: 'nobody' })).total).toBe(0)
  })

  describe('a connection with ?project= (TCK-318)', () => {
    const titles = (found: { issues: { title: string }[] }) => found.issues.map((issue) => issue.title).sort()
    const project = async (key: string) => (await call('POST', '/api/projects', { name: `${key} project`, key })).body.id as number
    test('list_issues keeps to its projects, unless the call names another, every one or a parent', async () => {
      const [web, api] = [await project('WEB'), await project('API')]
      await newIssue({ title: 'Tack' })
      await newIssue({ title: 'Web', projectId: web, parentNumber: 1 })
      await newIssue({ title: 'Api', projectId: api })
      const tool = await connect('?project=web')
      expect(titles(await tool('list_issues'))).toEqual(['Web'])
      expect(titles(await tool('list_issues', { project: 'TCK' }))).toEqual(['Tack'])
      expect(titles(await tool('list_issues', { project: '*' }))).toEqual(['Api', 'Tack', 'Web'])
      expect(titles(await (await connect('?project=API'))('list_issues', { parent: 'TCK-1' }))).toEqual(['Web'])
      expect(titles(await (await connect('?project=WEB, api,web'))('list_issues'))).toEqual(['Api', 'Web'])
      for (const none of ['', '?project=']) expect(titles(await (await connect(none))('list_issues'))).toEqual(['Api', 'Tack', 'Web'])
      // Any other issue still opens by its key.
      expect((await tool('get_issue', { key: 'TCK-1' })).title).toBe('Tack')
    })

    test('create_issue files in its project, and asks when that leaves more or fewer than one', async () => {
      const alone = await connect()
      expect((await alone('create_issue', { title: 'x' })).key).toBe('TCK-1')
      const web = await project('WEB')
      expect((await (await connect('?project=WEB'))('create_issue', { title: 'x' })).key).toBe('WEB-1')
      expect((await (await connect('?project=WEB,web'))('create_issue', { title: 'x' })).key).toBe('WEB-2')
      expect((await (await connect('?project=WEB'))('create_issue', { title: 'x', project: 'TCK' })).key).toBe('TCK-2')
      const which = { error: 'Which project? Give project, one of: TCK (Tack), WEB (WEB project)' }
      expect(await alone('create_issue', { title: 'x' })).toEqual(which)
      expect(await (await connect('?project=TCK,WEB'))('create_issue', { title: 'x' })).toEqual(which)
      await call('PATCH', `/api/projects/${web}`, { archived: true })
      expect((await alone('create_issue', { title: 'x' })).key).toBe('TCK-3')
      expect((await (await connect('?project=WEB'))('create_issue', { title: 'x' })).error).toBe('Which project? Give project, one of: TCK (Tack)')
    })

    test('the instructions name its projects, and a project that does not exist is refused', async () => {
      await project('WEB')
      expect((await connect('?project=web')).client.getInstructions()).toMatch(/This connection works in WEB\./)
      expect((await connect()).client.getInstructions()).not.toMatch(/This connection works in/)
      await expect(connect('?project=WEB,NOPE')).rejects.toThrow(/No project NOPE\. Projects: TCK, WEB/)
    })
  })

  test('mistakes come back as tool errors naming what exists', async () => {
    const tool = await connect()
    await newIssue()
    expect(await tool('get_issue', { key: 'TCK-99' })).toEqual({ error: 'No issue TCK-99' })
    expect((await tool('update_issue', { key: 'TCK-1', assignee: 'Bob' })).error).toMatch(/^Nobody matches Bob\. People: .*Ada Lovelace/)
    expect((await tool('create_issue', { title: 'x', labels: ['nope'] })).error).toMatch(/^No label nope/)
    // The route's own checks still apply.
    expect(await tool('update_issue', { key: 'TCK-1' })).toEqual({ error: 'Nothing to update' })
  })

  test('text with "\\n" typed as two characters and no line break is refused; text with real ones may quote it', async () => {
    const tool = await connect()
    await newIssue()
    const slip = await tool('create_issue', { title: 'x', description: 'First line.\\n\\n- a bullet' })
    expect(slip.error).toMatch(/typed as two characters/)
    expect((await tool('update_issue', { key: 'TCK-1', edit: { new: 'one\\ntwo' } })).error).toMatch(/typed as two characters/)
    expect((await tool('comment', { key: 'TCK-1', body: 'Escapes like `\\n` break it.\nSecond line.' })).id).toEqual(expect.any(Number))
  })

  test('relations, sub-issues and the inbox work by key', async () => {
    const tool = await connect()
    await newIssue({ title: 'One' })
    await newIssue({ title: 'Two' })
    await tool('relate', { key: 'TCK-1', type: 'blocked-by', other: 'TCK-2' })
    await tool('update_issue', { key: 'TCK-2', parent: 'TCK-1' })
    const one = await tool('get_issue', { key: 'TCK-1' })
    expect(one.relations).toEqual([{ type: 'blocked-by', key: 'TCK-2', title: 'Two', status: 'todo' }])
    expect(one.subIssues).toEqual([{ key: 'TCK-2', title: 'Two', status: 'todo' }])

    await call('PATCH', '/api/issues/1', { assigneeId: 'claude' })
    await comment(1, 'Can you take this?')
    const inbox = await tool('inbox')
    expect(inbox).toEqual([
      {
        key: 'TCK-1',
        title: 'One',
        status: 'todo',
        events: [
          { reason: 'activity', what: 'comment', by: 'Ada Lovelace', at: expect.any(String), body: 'Can you take this?' },
          { reason: 'assigned', what: 'assignee', by: 'Ada Lovelace', at: expect.any(String) },
        ],
      },
    ])
    await comment(1, 'x'.repeat(600))
    expect((await tool('inbox'))[0].events[0].body).toBe(`${'x'.repeat(500)}… [cut: get_issue has the rest]`)
    await tool('mark_inbox', { keys: ['TCK-1'], read: true })
    expect(await tool('inbox')).toEqual([])
  })

  test('list_issues filters by due date and by parent', async () => {
    const tool = await connect()
    await newIssue({ title: 'Parent' })
    await newIssue({ title: 'Late', dueDate: '2026-12-01', parentNumber: 1 })
    await newIssue({ title: 'Due today', dueDate: '2026-12-15' })
    const titles = async (args: Record<string, unknown>) => (await tool('list_issues', args)).issues.map((issue: { title: string }) => issue.title)
    expect(await titles({ dueBefore: '2026-12-15' })).toEqual(['Late'])
    expect((await titles({ dueBefore: '2026-12-16' })).sort()).toEqual(['Due today', 'Late'])
    expect(await titles({ parent: 'TCK-1' })).toEqual(['Late'])
    expect((await tool('list_issues', { dueBefore: 'tomorrow' })).error).toMatch(/A day like 2026-12-31/)
  })

  test('addLabels and removeLabels change single labels and keep the rest', async () => {
    const tool = await connect()
    for (const name of ['Bug', 'UI', 'Docs']) await call('POST', '/api/labels', { name })
    await tool('create_issue', { title: 'x', labels: ['Bug', 'UI'] })
    expect((await tool('update_issue', { key: 'TCK-1', addLabels: ['docs', 'Bug'], removeLabels: ['UI'] })).labels).toEqual(['Bug', 'Docs'])
    expect((await tool('update_issue', { key: 'TCK-1', labels: [], addLabels: ['UI'] })).error).toBe(
      'Give labels, or addLabels and removeLabels, not both',
    )
  })
  test('edit changes one passage of a description or document, or adds a paragraph, and refuses an ambiguous one', async () => {
    const tool = await connect()
    await newIssue({ description: 'Steps: open the app. Then open the menu.' })
    await tool('update_issue', { key: 'TCK-1', edit: { old: 'the app', new: 'Settings' } })
    await tool('update_issue', { key: 'TCK-1', edit: { new: 'It crashes.' } })
    expect((await tool('get_issue', { key: 'TCK-1' })).description).toBe('Steps: open Settings. Then open the menu.\n\nIt crashes.')
    expect((await tool('update_issue', { key: 'TCK-1', edit: { old: 'open', new: 'x' } })).error).toMatch(/occurs more than once/)
    expect((await tool('update_issue', { key: 'TCK-1', edit: { old: 'nowhere', new: 'x' } })).error).toBe("edit.old doesn't occur in the text")
    expect((await tool('update_issue', { key: 'TCK-1', description: 'x', edit: { new: 'y' } })).error).toBe('Give description or edit, not both')

    const { id } = await tool('create_document', { title: 'Plan' })
    await tool('update_document', { id, edit: { new: '# Steps' } })
    await tool('update_document', { id, edit: { old: 'Steps', new: 'Plan' } })
    expect((await tool('get_document', { id })).content).toBe('# Plan')
    expect((await tool('update_document', { id, content: 'x', edit: { new: 'y' } })).error).toBe('Give content or edit, not both')
  })
  test('an edit keeps a change someone saves while it runs', async () => {
    const tool = await connect()
    const { id } = (await call('POST', '/api/documents', { title: 'Plan', content: 'One' })).body
    const pause = pauseAt(/^\s*UPDATE documents/)
    const editing = tool('update_document', { id, edit: { old: 'One', new: 'Uno' } })
    await pause.reached
    await call('PATCH', `/api/documents/${id}`, { content: 'One\n\nTwo' })
    pause.release()
    await editing
    expect((await tool('get_document', { id })).content).toBe('Uno\n\nTwo')
  })

  test('the agent edits and deletes its own comments only, and reacts to anyone’s', async () => {
    const tool = await connect()
    await newIssue()
    const { id } = await tool('comment', { key: 'TCK-1', body: 'First' })
    const theirs = await comment(1, 'From Ada')
    expect(await tool('edit_comment', { key: 'TCK-1', id, body: 'First, edited' })).toEqual({ ok: true })
    expect(await tool('edit_comment', { key: 'TCK-1', id: theirs.id, body: 'Hijacked' })).toEqual({ error: 'No such comment of yours' })

    expect(await tool('react', { key: 'TCK-1', id: theirs.id, emoji: '👍' })).toEqual([{ emoji: '👍', by: 'Claude' }])
    const read = await tool('get_issue', { key: 'TCK-1' })
    expect(read.activity.filter((event: { kind: string }) => event.kind === 'comment')).toMatchObject([
      { id, body: 'First, edited' },
      { id: theirs.id, body: 'From Ada', reactions: [{ emoji: '👍', by: 'Claude' }] },
    ])
    expect(await tool('react', { key: 'TCK-1', id: theirs.id, emoji: '👍' })).toEqual([])
    expect((await tool('react', { key: 'TCK-1', id: theirs.id, emoji: 'yes' })).error).toBe('emoji must be one emoji')

    expect(await tool('delete_comment', { key: 'TCK-1', id: theirs.id })).toEqual({ error: 'No such comment of yours' })
    expect(await tool('delete_comment', { key: 'TCK-1', id })).toEqual({ ok: true })
    expect((await activity(1)).map((event) => event.id)).not.toContain(id)
  })

  test('mark_inbox marks single issues read or unread, and archives them', async () => {
    const tool = await connect()
    await newIssue({ assigneeId: 'claude' })
    await newIssue({ assigneeId: 'claude' })
    await comment(1, 'One')
    await comment(2, 'Two')
    const unread = async () => [...new Set((await tool('inbox')).map((item: { key: string }) => item.key))]
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])
    expect(await tool('mark_inbox', { keys: ['TCK-1'], read: true })).toEqual({ ok: true })
    expect(await unread()).toEqual(['TCK-2'])
    await tool('mark_inbox', { keys: ['tck-1'], read: false })
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])

    await tool('mark_inbox', { keys: ['TCK-2'], archived: true })
    expect(await unread()).toEqual(['TCK-1'])
    const all = (await tool('inbox', { all: true })) as { key: string; events: { archived?: boolean }[] }[]
    expect(all.map(({ key, events }) => [key, events.map((event) => !!event.archived)])).toEqual([
      ['TCK-2', [true, true]],
      ['TCK-1', [false, false]],
    ])
    await tool('mark_inbox', { keys: ['TCK-2'], archived: false, read: false })
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])
    expect((await tool('mark_inbox', { keys: ['TCK-1'] })).error).toBe('Give read, archived or both')
  })

  test('get_issue shows the newest activity of a long issue and counts the rest', async () => {
    const tool = await connect()
    await newIssue()
    for (let index = 0; index < 55; index++) await comment(1, `Comment ${index}`)
    const issue = await tool('get_issue', { key: 'TCK-1' })
    expect(issue.olderActivity).toBe(5)
    expect(issue.activity).toHaveLength(50)
    expect(issue.activity.at(-1)).toMatchObject({ body: 'Comment 54' })
  })

  test('a key names one issue exactly, in any case, and so does one it used to have', async () => {
    const tool = await connect()
    await newIssue({ title: 'Moves' })
    await newIssue({ title: 'Stays' })
    const { id } = (await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })).body
    await call('PATCH', '/api/issues/1', { projectId: id })
    for (const key of ['WEB-1', ' web-1 ', 'TCK-1']) expect((await tool('get_issue', { key })).title).toBe('Moves')
    for (const key of ['TCK-2x', 'TCK-02', 'TCK', '2', 'WEB-2', '']) expect(await tool('get_issue', { key })).toEqual({ error: `No issue ${key}` })
    expect(await tool('relate', { key: 'TCK-1', type: 'blocks', other: 'TCK-9' })).toEqual({ error: 'No issue TCK-9' })
  })

  test('list_issues matches words in any case and alphabet, and gives each issue its parent and labels', async () => {
    const tool = await connect()
    await call('POST', '/api/labels', { name: 'Bug' })
    await newIssue({ title: 'Élan', labels: ['Bug'] })
    await newIssue({ title: 'Child', description: 'CAFÉ', parentNumber: 1 })
    expect((await tool('list_issues', { query: 'élan' })).issues).toEqual([{ key: 'TCK-1', title: 'Élan', status: 'todo', labels: ['Bug'] }])
    expect((await tool('list_issues', { query: 'café' })).issues).toEqual([{ key: 'TCK-2', title: 'Child', status: 'todo', parent: 'TCK-1' }])
    expect((await tool('list_issues', { label: 'bug', project: 'tck', status: ['todo'] })).total).toBe(1)
  })

  // What SQL's lower() and JavaScript's toLowerCase() disagree on: the Kelvin sign is a k, and İ an i with a dot after it.
  test('list_issues finds the same issues whether a word is looked for in SQL or in the Worker', async () => {
    const tool = await connect()
    await newIssue({ title: '\u212aelvin ALİ' })
    await newIssue({ title: 'İi 50%', description: 'O’Neil_x' })
    const found = async (query: string) => {
      const { total, issues } = await tool('list_issues', { query })
      expect(total).toBe(issues.length)
      return issues.map((issue: { key: string }) => issue.key).sort()
    }
    for (const query of ['kelvin', 'KELVIN ali', 'vin al', 'ali\u0307']) expect([query, await found(query)]).toEqual([query, ['TCK-1']])
    for (const query of ['50%', 'l_x', 'neil o’', `${'i '.repeat(150)} 50%`]) expect([query, await found(query)]).toEqual([query, ['TCK-2']])
    for (const query of ['i', '\u0307']) expect([query, await found(query)]).toEqual([query, ['TCK-1', 'TCK-2']])
    for (const query of ['ii', '5_%', 'elvin 50%', 'ali é']) expect([query, await found(query)]).toEqual([query, []])
  })

  test('list_issues answers the newest up to its limit, the lower number first of two that tie, and counts them all', async () => {
    const tool = await connect()
    for (const title of ['One', 'Two é', 'Three', 'Four é', 'Five']) await newIssue({ title, parentNumber: title === 'Three' ? 1 : null })
    await env.DB.prepare("UPDATE issues SET updated_at = CASE number WHEN 1 THEN '2026-01-01' WHEN 5 THEN '2026-01-03' ELSE '2026-01-02' END").run()
    const listed = async (args: object) => {
      const { total, issues } = await tool('list_issues', { ...args })
      return [total, ...issues.map((issue: { key: string }) => issue.key)]
    }
    expect(await listed({})).toEqual([5, 'TCK-5', 'TCK-2', 'TCK-3', 'TCK-4', 'TCK-1'])
    expect(await listed({ limit: 3 })).toEqual([5, 'TCK-5', 'TCK-2', 'TCK-3'])
    expect(await listed({ limit: 1, query: 'é' })).toEqual([2, 'TCK-2'])
    expect(await listed({ limit: 1, query: 'o' })).toEqual([3, 'TCK-2'])
    expect((await tool('list_issues', { limit: 3 })).issues[2]).toEqual({ key: 'TCK-3', title: 'Three', status: 'todo', parent: 'TCK-1' })
  })

  test('get_issue shows commits and pull requests in short, with the checks that fail', async () => {
    const tool = await connect()
    await newIssue()
    await env.DB.batch(
      [
        "INSERT INTO pull_requests (repo, number, title, url, state, author, updated_at, head_sha) VALUES ('o/r', 1, 'Fix', 'https://x/1', 'open', 'x', '2026-12-01', 'abcdef1234')",
        "INSERT INTO issue_pull_requests (issue_number, repo, pr_number, moves) VALUES (1, 'o/r', 1, 1)",
        "INSERT INTO commit_statuses (repo, sha, context, state, url, updated_at) VALUES ('o/r', 'abcdef1234', 'ci', 'failure', 'https://x/ci', '2026-12-01'), ('o/r', 'abcdef1234', 'lint', 'success', 'https://x/lint', '2026-12-01')",
        "INSERT INTO commits (repo, sha, message, url, pushed_at) VALUES ('o/r', 'abcdef1234', 'Fix it' || char(10) || 'At length', 'u', '2026-12-01')",
        "INSERT INTO issue_commits (issue_number, repo, sha) VALUES (1, 'o/r', 'abcdef1234')",
      ].map((sql) => env.DB.prepare(sql)),
    )
    expect(await tool('get_issue', { key: 'TCK-1' })).toMatchObject({
      pullRequests: [
        {
          number: 1,
          title: 'Fix',
          url: 'https://x/1',
          state: 'open',
          checks: 'failing',
          fixes: true,
          failing: [{ name: 'ci', url: 'https://x/ci' }],
        },
      ],
      commits: ['abcdef1 Fix it'],
    })
  })

  test('list_issues finds words in any order, and no part of one (TCK-215)', async () => {
    const tool = await connect()
    await newIssue({ title: 'Users cannot reset password' })
    await newIssue({ title: 'Better onion icons' })
    const found = async (query: string) => (await tool('list_issues', { query })).issues.map((issue: { key: string }) => issue.key)
    expect(await found(' password\t reset ')).toEqual(['TCK-1'])
    expect(await found('session')).toEqual([])
  })

  test('changes name the parent, related issues and projects by key (TCK-219)', async () => {
    const tool = await connect()
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await call('POST', '/api/projects', { name: 'Gone', key: 'GONE' })
    for (const projectId of [2, 1, 1]) await newIssue({ projectId })
    await call('PATCH', '/api/issues/3', { assigneeId: 'claude' })
    const { cursor } = await tool('wait', { seconds: 0 })
    await call('PATCH', '/api/issues/3', { parentNumber: 1 })
    await call('PUT', '/api/issues/3/relations/2', { type: 'blocks' })
    await call('PATCH', '/api/issues/3', { projectId: 3 })
    await call('PATCH', '/api/issues/3', { projectId: 2, parentNumber: null })
    await call('DELETE', '/api/projects/3')
    const expected = [
      { kind: 'parent', to: 'WEB-1' },
      { kind: 'relation', to: { type: 'blocks', key: 'TCK-1' } },
      { kind: 'project', from: 'TCK', to: 'a deleted project' },
      { kind: 'project', from: 'a deleted project', to: 'WEB' },
      { kind: 'parent', from: 'WEB-1' },
    ]
    expect((await tool('get_issue', { key: 'WEB-2', changes: true })).activity.slice(2)).toMatchObject(expected)
    expect((await tool('wait', { cursor, seconds: 0 })).happened).toMatchObject(expected)
  })

  test('ask needs a person, and a reply to a reply says which comment to answer (TCK-228)', async () => {
    const tool = await connect()
    await newIssue()
    const options = [
      { label: 'A', reason: 'a' },
      { label: 'B', reason: 'b' },
    ]
    for (const askedOf of ['nobody', ' ']) {
      expect((await tool('ask', { key: 'TCK-1', question: 'Which?', options, askedOf })).error).toMatch(/^askedOf must name a person\. People: Ada/)
    }
    const { id } = await comment(1, 'First')
    const reply = await tool('comment', { key: 'TCK-1', body: 'Second', replyTo: id })
    expect((await tool('comment', { key: 'TCK-1', body: 'Third', replyTo: reply.id })).error).toMatch(`reply to comment ${id}`)
  })
})
