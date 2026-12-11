import {
  SESSION_COOKIE,
  checkPassword,
  clearedSessionCookie,
  createSession,
  readCookie,
  sessionCookie,
  verifySession,
} from './auth'
import { parseDocumentPatch, parseNewDocument } from './document-input'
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

const documentColumns =
  'id, title, content, icon, color, author_id AS authorId, last_edited_by AS lastEditedBy, created_at AS createdAt, updated_at AS updatedAt'
const selectDocuments = `SELECT ${documentColumns} FROM documents`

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

type User = { id: string; email: string; name: string }

// Answers sign-in and sign-out, or returns the signed-in user for every other route (a Response when there is none).
async function authenticate(request: Request, env: Env, path: string): Promise<Response | User> {
  const db = env.DB
  if (path === '/api/login' && request.method === 'POST') {
    const ip = request.headers.get('cf-connecting-ip') ?? 'local'
    if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return error(429, 'Too many attempts. Wait a minute and try again.')
    const body = (await readJson(request)) as { email?: unknown; password?: unknown } | undefined
    const { email, password } = body ?? {}
    if (typeof email !== 'string' || typeof password !== 'string') return error(400, 'email and password are required')
    const user = await db
      .prepare('SELECT id, email, name, password_hash AS passwordHash FROM users WHERE email = ?')
      .bind(email.trim())
      .first<User & { passwordHash: string | null }>()
    if (!(await checkPassword(password, user?.passwordHash ?? null)) || !user) return error(401, 'Wrong email or password')
    const session = await createSession(user.id, env.SESSION_SECRET)
    const { passwordHash: _, ...signedIn } = user
    return Response.json(signedIn, { headers: { 'set-cookie': sessionCookie(session) } })
  }
  if (path === '/api/logout' && request.method === 'POST') {
    return new Response(null, { status: 204, headers: { 'set-cookie': clearedSessionCookie } })
  }
  const userId = await verifySession(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET)
  // Looked up on every request, so deleting a user signs them out at once.
  const user = userId && (await db.prepare('SELECT id, email, name FROM users WHERE id = ?').bind(userId).first<User>())
  return user || (await devUser(request, env)) || error(401, 'Sign in first')
}

// Local dev skips sign-in: when DEV_AUTO_SIGN_IN holds an email (cloudflare.config.ts sets it only under `pnpm dev`),
// a request with no session counts as that user. Only on a localhost address, so it does nothing on a deployed Worker.
async function devUser(request: Request, env: Env) {
  const email = env.DEV_AUTO_SIGN_IN
  const host = new URL(request.url).hostname
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]'
  if (!email || !local) return null
  return env.DB.prepare('SELECT id, email, name FROM users WHERE email = ?').bind(email).first<User>()
}

const userExists = async (db: D1Database, id: string | null | undefined) =>
  !id || (await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(id).first()) !== null

async function handleApi(request: Request, env: Env, path: string): Promise<Response> {
  const db = env.DB

  if (path === '/api/health') return Response.json({ ok: true })

  // Fails closed: without the secret nobody can sign in, and every other route stays locked.
  if (!env.SESSION_SECRET) return error(503, "Sign-in isn't set up on this server")
  const user = await authenticate(request, env, path)
  if (user instanceof Response) return user

  if (path === '/api/session') return Response.json(user)

  if (path === '/api/issues' && request.method === 'GET') {
    const [issues, labels, users] = await db.batch<unknown>([
      db.prepare(`${selectIssues} ORDER BY number`),
      db.prepare('SELECT name, color FROM labels ORDER BY name'),
      db.prepare('SELECT id, name FROM users ORDER BY name'),
    ])
    return Response.json({ issues: (issues.results as IssueRow[]).map(toIssue), labels: labels.results, users: users.results })
  }

  if (path === '/api/issues' && request.method === 'POST') {
    const parsed = parseNewIssue(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { title, description, status, priority, assigneeId } = parsed.value
    if (!(await userExists(db, assigneeId))) return error(400, 'assigneeId is not a user')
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
    if (!(await userExists(db, parsed.value.assigneeId))) return error(400, 'assigneeId is not a user')
    const fields = Object.entries(parsed.value) as [keyof IssueInput, unknown][]
    const set = fields.map(([field]) => `${columns[field]} = ?`).join(', ')
    const updated = await db
      .prepare(`UPDATE issues SET ${set}, updated_at = ${now} WHERE number = ? RETURNING number`)
      .bind(...fields.map(([, value]) => value), Number(match[1]))
      .first()
    if (!updated) return error(404, 'No such issue')
    return Response.json(await getIssue(db, Number(match[1])))
  }

  if (path === '/api/documents' && request.method === 'GET') {
    const { results } = await db.prepare(`${selectDocuments} ORDER BY updated_at DESC`).all()
    return Response.json(results)
  }

  if (path === '/api/documents' && request.method === 'POST') {
    const parsed = parseNewDocument(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const created = await db
      .prepare(
        `INSERT INTO documents (title, content, icon, color, author_id, last_edited_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING ${documentColumns}`,
      )
      .bind(parsed.value.title, parsed.value.content, parsed.value.icon, parsed.value.color, user.id, user.id)
      .first()
    return Response.json(created, { status: 201 })
  }

  const document = path.match(/^\/api\/documents\/(\d+)$/)
  if (document && request.method === 'PATCH') {
    const parsed = parseDocumentPatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    // Only the parsed fields, whose names are DocumentInput's own, end up in SET.
    const fields = Object.entries(parsed.value)
    const set = fields.map(([field]) => `${field} = ?`).join(', ')
    const updated = await db
      .prepare(
        `UPDATE documents SET ${set}, last_edited_by = ?, updated_at = ${now} WHERE id = ? RETURNING ${documentColumns}`,
      )
      .bind(...fields.map(([, value]) => value), user.id, Number(document[1]))
      .first()
    return updated ? Response.json(updated) : error(404, 'No such document')
  }

  if (document && request.method === 'DELETE') {
    const deleted = await db.prepare('DELETE FROM documents WHERE id = ? RETURNING id').bind(Number(document[1])).first()
    return deleted ? new Response(null, { status: 204 }) : error(404, 'No such document')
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
