// Imports from Linear and GitHub (worker/routes/import-issues.ts): into one project beside what's there, people matched.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { call, newIssue, notifications, rows } from './api-harness'

const csv = [
  'ID,Team,Title,Description,Status,Priority,Creator,Assignee,Labels,Created,Completed,Canceled,Due Date,Parent issue',
  'ENG-1,Eng,Parent,"Line one, with a comma\nand a ""quote""",Done,High,Ada Lovelace,grace@tack.test,"bug, Feature",2024-01-02T10:00:00.000Z,2024-02-01T00:00:00.000Z,,2024-03-01,',
  'ENG-2,Eng,Child,,Shipped,No priority,Someone Else,,,2024-01-03T10:00:00.000Z,2024-01-05T00:00:00.000Z,,,ENG-1',
].join('\r\n')

const imported = () =>
  rows(
    `SELECT p.key || '-' || i.key_number AS key, i.title, i.description, i.status, i.priority, i.assignee_id AS assignee, i.due_date AS due,
       i.completed_at AS completed, (SELECT key_number FROM issues WHERE number = i.parent_number) AS parent,
       (SELECT group_concat(label_name, ',') FROM (SELECT label_name FROM issue_labels WHERE issue_number = i.number ORDER BY label_name)) AS labels,
       (SELECT user_id FROM issue_events WHERE issue_number = i.number AND kind = 'created') AS author
     FROM issues i JOIN projects p ON p.id = i.project_id WHERE p.key = 'WEB' ORDER BY i.key_number`,
  )

describe('importing issues', () => {
  afterEach(() => vi.restoreAllMocks())

  test('a Linear CSV lands in the project picked, beside existing issues, with statuses, parents, labels and people', async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await call('POST', '/api/labels', { name: 'Bug' })
    await newIssue({ projectId: 2, assigneeId: 'grace' })
    const before = await notifications()
    const answer = await call('POST', '/api/import/linear', { project: 2, csv })
    expect(answer).toMatchObject({ status: 200, body: { imported: { issues: 2, comments: 0 } } })
    const [, parent, child] = await imported()
    expect(parent).toEqual({
      key: 'WEB-2',
      title: 'Parent',
      description: 'Line one, with a comma\nand a "quote"\n\n*Imported from Linear ENG-1*',
      status: 'done',
      priority: 'high',
      assignee: 'grace',
      due: '2024-03-01',
      completed: '2024-02-01T00:00:00.000Z',
      parent: null,
      labels: 'Bug,Feature',
      author: 'ada',
    })
    // An unknown status falls back on its dates; an unknown person stays in the text.
    expect(child).toMatchObject({ key: 'WEB-3', status: 'done', parent: 2, description: '*Imported from Linear ENG-2, opened by Someone Else*' })
    expect(await rows('SELECT name FROM labels ORDER BY name')).toEqual([{ name: 'Bug' }, { name: 'Feature' }])
    expect(await notifications()).toEqual(before)
  })

  test("a GitHub repository's issues come with their comments, without its pull requests", async () => {
    await call('POST', '/api/projects', { name: 'Website', key: 'WEB' })
    await rows("UPDATE users SET github_login = 'GraceH' WHERE id = 'grace'")
    const asked: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input)
      asked.push(`${url} ${new Headers(init?.headers).get('authorization')}`)
      if (url.includes('/repos/o/r/issues?')) {
        return Response.json([
          {
            number: 1,
            title: 'Crash',
            body: 'Boom',
            html_url: 'https://github.com/o/r/issues/1',
            state: 'closed',
            state_reason: 'not_planned',
            created_at: '2024-01-01T00:00:00Z',
            closed_at: '2024-01-02T00:00:00Z',
            user: { login: 'graceh' },
            assignee: null,
            labels: [{ name: 'bug' }],
          },
          {
            number: 2,
            title: 'A PR',
            body: null,
            html_url: 'https://github.com/o/r/pull/2',
            state: 'open',
            created_at: '2024-01-01T00:00:00Z',
            closed_at: null,
            user: null,
            assignee: null,
            labels: [],
            pull_request: {},
          },
        ])
      }
      if (url.includes('/repos/o/r/issues/comments?')) {
        return Response.json([
          {
            issue_url: 'https://api.github.com/repos/o/r/issues/1',
            body: 'Same here',
            created_at: '2024-01-01T05:00:00Z',
            user: { login: 'stranger' },
          },
        ])
      }
      return new Response('{"message":"Not Found"}', { status: 404 })
    })
    const answer = await call('POST', '/api/import/github', { project: 'web', repo: 'https://github.com/o/r', token: 'pat' })
    expect(answer).toMatchObject({ status: 200, body: { imported: { issues: 1, comments: 1 } } })
    expect(asked.every((line) => line.endsWith('Bearer pat'))).toBe(true)
    expect(await imported()).toMatchObject([
      {
        key: 'WEB-1',
        status: 'canceled',
        author: 'grace',
        labels: 'bug',
        description: 'Boom\n\n*Imported from [o/r#1](https://github.com/o/r/issues/1)*',
      },
    ])
    expect(await rows("SELECT user_id AS who, body, created_at AS at FROM issue_events WHERE kind = 'comment'")).toEqual([
      { who: 'ada', body: '*stranger wrote:*\n\nSame here', at: '2024-01-01T05:00:00.000Z' },
    ])

    expect((await call('POST', '/api/import/github', { project: 2, repo: 'o/missing' })).body.error).toMatch(/no repository o\/missing/)
  })

  test('refuses a file that is not a Linear export, and a missing project', async () => {
    expect((await call('POST', '/api/import/linear', { project: 1, csv: 'a,b\n1,2' })).status).toBe(400)
    expect((await call('POST', '/api/import/linear', { project: 99, csv })).status).toBe(400)
    expect((await call('POST', '/api/import/github', { project: 1, repo: '../etc' })).status).toBe(400)
  })
})
