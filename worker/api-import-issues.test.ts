// Imports from Linear and GitHub (worker/routes/import-issues.ts): into one project beside what's there, people matched.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { call, newIssue, notifications, pauseAt, rows } from './api-harness'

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

  test('each lands above the last in Manual order, the topmost found by an index instead of reading every issue', async () => {
    await newIssue()
    const list = ['ID,Title,Status,Created', 'A-1,Newest,Todo,2026-01-03', 'A-2,Oldest,Todo,2026-01-01', 'A-3,Middle,Todo,2026-01-02'].join('\n')
    await call('POST', '/api/import/linear', { project: 1, csv: list })
    expect(await rows('SELECT title, sort_order AS place FROM issues ORDER BY sort_order')).toEqual([
      { title: 'Newest', place: -3 },
      { title: 'Middle', place: -2 },
      { title: 'Oldest', place: -1 },
      { title: 'An issue', place: 0 },
    ])

    const [trigger] = (await rows("SELECT sql FROM sqlite_master WHERE name = 'place_new_issue'")) as { sql: string }[]
    const topmost = 'SELECT min(sort_order) FROM issues WHERE number IS NOT NEW.number'
    expect(trigger!.sql).toContain(topmost)
    expect(await rows(`EXPLAIN QUERY PLAN ${topmost.replace('NEW.number', '1')}`)).toMatchObject([
      { detail: 'SEARCH issues USING COVERING INDEX issues_by_sort_order' },
    ])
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

  const header = 'ID,Title,Description,Status,Labels,Parent issue'
  const load = (...lines: string[]) => call('POST', '/api/import/linear', { project: 1, csv: [header, ...lines].join('\n') })

  test('an issue over Tack’s limits is made to fit, losing nothing, so it can be edited after (TCK-224)', async () => {
    const title = `Long ${'t'.repeat(250)}`
    const paragraphs = Array.from({ length: 30 }, (_, index) => `${index} ${'d'.repeat(800)}`)
    const labels = ['.', 'l'.repeat(50), ...Array.from({ length: 24 }, (_, index) => `label ${index}`)]
    expect((await load(`A-1,\0${title},"${paragraphs.join('\n\n')}",Todo,"${labels.join(',')}",`)).body).toEqual({
      imported: { issues: 1, comments: 0 },
    })
    const issue = (await call('GET', '/api/issues/1')).body
    expect(issue.title).toBe(`${title.slice(0, 199)}…`)
    expect(issue.labels).toHaveLength(20)
    expect(issue.labels).toContain(`${'l'.repeat(39)}…`)
    const comments = (await rows("SELECT body FROM issue_events WHERE kind = 'comment' ORDER BY id")).map((row) => String(row.body))
    const whole = [issue.description, ...comments].join('\n\n')
    for (const part of [title, ...paragraphs, 'Also labeled: ., label 19, label 20', '*Imported from Linear A-1*']) expect(whole).toContain(part)
    for (const body of comments) expect(body.length).toBeLessThanOrEqual(10_000)
    const { title: saved, description, labels: names } = issue
    expect((await call('PATCH', '/api/issues/1', { title: saved, description, labels: names })).status).toBe(200)
  })

  test('parents that lead back to the issue are left out, and labels match in any case, accents too', async () => {
    await call('POST', '/api/labels', { name: 'Été' })
    await load('A-1,Self,,Todo,été,A-1', 'A-2,Two,,Todo,,A-3', 'A-3,Three,,Todo,,A-2', 'A-4,Four,,Todo,,A-2')
    expect(
      await rows('SELECT title, (SELECT title FROM issues AS p WHERE p.number = i.parent_number) AS parent FROM issues AS i ORDER BY number'),
    ).toEqual([
      { title: 'Self', parent: null },
      { title: 'Two', parent: null },
      { title: 'Three', parent: null },
      { title: 'Four', parent: 'Two' },
    ])
    expect(await rows('SELECT name FROM labels')).toEqual([{ name: 'Été' }])
  })

  test('a file with an ID twice or missing is refused by name (TCK-267)', async () => {
    expect(await load('A-1,One,,Todo,,', 'A-1,Again,,Todo,,')).toMatchObject({
      status: 400,
      body: { error: 'The file has A-1 twice: each issue needs its own ID' },
    })
    expect(await load(',One,,Todo,,')).toMatchObject({ status: 400, body: { error: 'An issue in the file has no ID' } })
  })

  test('an issue and a label made while it runs don’t fail the import', async () => {
    const pause = pauseAt(/^INSERT INTO labels/)
    const late = load('A-1,Imported,,Todo,bug,')
    await pause.reached
    await newIssue()
    await call('POST', '/api/labels', { name: 'Bug' })
    pause.release()
    expect((await late).status).toBe(200)
    expect(await rows('SELECT title FROM issues ORDER BY number')).toEqual([{ title: 'An issue' }, { title: 'Imported' }])
    expect(await rows('SELECT label_name AS name FROM issue_labels')).toEqual([{ name: 'Bug' }])
  })
})
