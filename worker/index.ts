import { type IssueInput, parseIssuePatch, parseNewIssue } from './issue-input'

type IssueRow = {
  number: number
  title: string
  description: string
  status: string
  priority: string
  assigneeId: string | null
  createdAt: string
  updatedAt: string
  labels: string
}

const selectIssues = `
  SELECT number, title, description, status, priority, assignee_id AS assigneeId,
    created_at AS createdAt, updated_at AS updatedAt,
    (SELECT json_group_array(label_name) FROM issue_labels WHERE issue_number = issues.number) AS labels
  FROM issues`

const now = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"

// Only these columns can be written, so building SET from a parsed patch is safe.
const columns: Record<keyof IssueInput, string> = {
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee_id',
}

const toIssue = (row: IssueRow) => ({ ...row, labels: JSON.parse(row.labels) as string[] })

const error = (status: number, message: string) => Response.json({ error: message }, { status })

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

async function getIssue(db: D1Database, number: number) {
  const row = await db.prepare(`${selectIssues} WHERE number = ?`).bind(number).first<IssueRow>()
  return row && toIssue(row)
}

async function handleApi(request: Request, env: Env, path: string): Promise<Response> {
  const db = env.DB

  if (path === '/api/health') return Response.json({ ok: true })

  if (path === '/api/issues' && request.method === 'GET') {
    const [issues, labels] = await db.batch<IssueRow | { name: string; color: string }>([
      db.prepare(`${selectIssues} ORDER BY number`),
      db.prepare('SELECT name, color FROM labels ORDER BY name'),
    ])
    return Response.json({ issues: (issues.results as IssueRow[]).map(toIssue), labels: labels.results })
  }

  if (path === '/api/issues' && request.method === 'POST') {
    const parsed = parseNewIssue(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { title, description, status, priority, assigneeId } = parsed.value
    const created = await db
      .prepare('INSERT INTO issues (title, description, status, priority, assignee_id) VALUES (?, ?, ?, ?, ?) RETURNING number')
      .bind(title, description, status, priority, assigneeId)
      .first<{ number: number }>()
    return Response.json(await getIssue(db, created!.number), { status: 201 })
  }

  const match = path.match(/^\/api\/issues\/(\d+)$/)
  if (match && request.method === 'PATCH') {
    const parsed = parseIssuePatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const fields = Object.entries(parsed.value) as [keyof IssueInput, unknown][]
    const set = fields.map(([field]) => `${columns[field]} = ?`).join(', ')
    const updated = await db
      .prepare(`UPDATE issues SET ${set}, updated_at = ${now} WHERE number = ? RETURNING number`)
      .bind(...fields.map(([, value]) => value), Number(match[1]))
      .first()
    if (!updated) return error(404, 'No such issue')
    return Response.json(await getIssue(db, Number(match[1])))
  }

  return error(404, 'Not found')
}

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api/')) return handleApi(request, env, path)
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
