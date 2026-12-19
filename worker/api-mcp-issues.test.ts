// The MCP server's issue tools, driven by a real MCP client: issues, comments, questions, relations and the inbox.
import { describe, expect, test } from 'vitest'
import { activity, call, comment, newIssue, notifications, pauseAt } from './api-harness'
import { connect } from './api-mcp-client'

describe('MCP', () => {
  test('the agent creates, changes and comments on issues under its own name, and people are told', async () => {
    const tool = await connect()
    await call('POST', '/api/labels', { name: 'Bug' })
    const created = await tool('create_issue', { title: 'Fix login', labels: ['bug'], assignee: 'ada' })
    expect(created).toMatchObject({ key: 'TCK-1', status: 'todo', priority: 'none', assignee: 'Ada Lovelace', labels: ['Bug'] })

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
    expect(left).toHaveLength(5)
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
    expect(inbox.map((item: { key: string; reason: string; by: string }) => [item.key, item.reason, item.by])).toEqual([
      ['TCK-1', 'activity', 'Ada Lovelace'],
      ['TCK-1', 'assigned', 'Ada Lovelace'],
    ])
    expect(await tool('inbox')).toHaveLength(2)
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
    expect(
      (await tool('inbox', { all: true })).filter((item: { archived?: boolean }) => item.archived).map((item: { key: string }) => item.key),
    ).toEqual(['TCK-2', 'TCK-2'])
    await tool('mark_inbox', { keys: ['TCK-2'], archived: false, read: false })
    expect(await unread()).toEqual(['TCK-2', 'TCK-1'])
    expect((await tool('mark_inbox', { keys: ['TCK-1'] })).error).toBe('Give read, archived or both')
  })

  test('get_issue shows the newest activity of a long issue and counts the rest', async () => {
    const tool = await connect()
    await newIssue()
    for (let index = 0; index < 55; index++) await comment(1, `Comment ${index}`)
    const issue = await tool('get_issue', { key: 'TCK-1' })
    expect(issue.olderActivity).toBe(6)
    expect(issue.activity).toHaveLength(50)
    expect(issue.activity.at(-1)).toMatchObject({ body: 'Comment 54' })
  })
})
