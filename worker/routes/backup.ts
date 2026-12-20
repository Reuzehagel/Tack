// Export and import: the whole Tack as one JSON file (people without passwords or tokens, plus the uploaded images),
// and that file loaded into an empty Tack, on Cloudflare or self-hosted alike. Settings → Export and import and
// `pnpm backup` call these routes, beside import-issues.ts's from Linear and GitHub.
import { createSession, sessionCookie } from '../auth'
import { checkUpload } from '../uploads'
import { importRoute } from './import-issues'
import { type Context, type Route, error, readJson } from './table'

// Every table a Tack's work lives in, in the order import fills them (labels and issues before issue_labels, whose
// foreign keys D1 enforces). Left out: sign-in state (sessions, codes, invites), each person's Inbox, the GitHub
// link's secrets and installations (made again on the new Tack), and checks, which age out in a month anyway.
const tables = [
  'users',
  'projects',
  'project_former_keys',
  'labels',
  'issues',
  'issue_former_keys',
  'issue_labels',
  'issue_relations',
  'documents',
  'issue_documents',
  'issue_events',
  'comment_reactions',
  'questions',
  'uploads',
  'pull_requests',
  'issue_pull_requests',
  'pull_request_reviews',
  'commits',
  'issue_commits',
] as const

// A person's row without their password, token, session version or agent webhook.
const userColumns = ['id', 'email', 'name', 'avatar_url', 'created_at', 'is_agent', 'github_id', 'github_login']

type Row = Record<string, string | number | null>
export type Backup = { tack: 1; exportedAt: string; tables: Record<string, Row[]>; uploads: { id: string; data: string }[] }

const uploadId = /^[0-9a-f-]{36}$/

function toBase64(bytes: Uint8Array) {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

async function exportAll({ db, env }: Context) {
  const backup: Backup = { tack: 1, exportedAt: new Date().toISOString(), tables: {}, uploads: [] }
  for (const table of tables) {
    const columns = table === 'users' ? userColumns.join(', ') : '*'
    backup.tables[table] = (await db.prepare(`SELECT ${columns} FROM ${table}`).all<Row>()).results
  }
  // shortcut: every image is held in memory as base64 at once, fine for hundreds of images; a Tack with gigabytes of
  // them would need a streamed archive instead.
  for (const { id } of backup.tables.uploads!) {
    const object = await env.UPLOADS.get(String(id))
    // Swept already: its row goes the next sweep.
    if (object) backup.uploads.push({ id: String(id), data: toBase64(new Uint8Array(await new Response(object.body).arrayBuffer())) })
  }
  const day = backup.exportedAt.slice(0, 10)
  return Response.json(backup, { headers: { 'content-disposition': `attachment; filename="tack-${day}.json"` } })
}

// The file's tables and images, checked: only known tables and their real columns (they become SQL identifiers), plain
// values, and images Tack would have taken as uploads. Answers the error to show instead when it isn't one.
async function parseBackup(db: D1Database, body: unknown) {
  const file = body as Partial<Backup> | undefined
  if (!file || typeof file !== 'object' || file.tack !== 1 || !file.tables || typeof file.tables !== 'object') {
    return "That isn't a Tack export file"
  }
  const rows: [table: string, rows: Row[]][] = []
  for (const [table, list] of Object.entries(file.tables)) {
    if (!(tables as readonly string[]).includes(table)) return `The file has a table Tack doesn't know: ${table}`
    if (!Array.isArray(list)) return `${table} must be a list of rows`
    const known =
      table === 'users'
        ? userColumns
        : (await db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>()).results.map(({ name }) => name)
    for (const row of list as unknown[]) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) return `${table} must be a list of rows`
      for (const [column, value] of Object.entries(row)) {
        if (!known.includes(column)) return `${table} has a column this Tack doesn't: ${column}. Update Tack and import again.`
        if (value !== null && typeof value !== 'string' && !(typeof value === 'number' && Number.isFinite(value))) {
          return `${table}.${column} holds a value that isn't text, a number or null`
        }
      }
    }
    rows.push([table, list as Row[]])
  }
  rows.sort(([a], [b]) => tables.indexOf(a as (typeof tables)[number]) - tables.indexOf(b as (typeof tables)[number]))

  const listed = new Set(rows.find(([table]) => table === 'uploads')?.[1].map((row) => row.id))
  const images: { id: string; bytes: Uint8Array; type: string }[] = []
  for (const upload of Array.isArray(file.uploads) ? (file.uploads as unknown[]) : []) {
    const { id, data } = (upload ?? {}) as { id?: unknown; data?: unknown }
    // The id names a file on a self-hosted server, so nothing but a UUID's characters.
    if (typeof id !== 'string' || !uploadId.test(id) || !listed.has(id) || typeof data !== 'string') return 'An image in the file is damaged'
    let bytes: Uint8Array
    try {
      bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    } catch {
      return 'An image in the file is damaged'
    }
    const checked = checkUpload(bytes)
    if (!checked.ok) return `An image in the file isn't one Tack takes: ${checked.error}`
    images.push({ id, bytes, type: checked.type })
  }
  return { rows, images }
}

async function importAll({ request, db, env, user }: Context) {
  const parsed = await parseBackup(db, await readJson(request))
  if (typeof parsed === 'string') return error(400, parsed)
  const { rows, images } = parsed

  if ((await db.prepare('SELECT EXISTS (SELECT 1 FROM issues) OR EXISTS (SELECT 1 FROM documents) AS used').first<{ used: number }>())!.used) {
    return error(409, 'This Tack already has issues or documents. Import goes into an empty Tack only.')
  }
  const people = rows.find(([table]) => table === 'users')?.[1] ?? []
  const emails = JSON.stringify(people.map((person) => person.email))
  const taken = await db
    .prepare('SELECT email FROM users WHERE id <> ? AND email IN (SELECT value FROM json_each(?))')
    .bind(user.id, emails)
    .first<{ email: string }>()
  if (taken) return error(409, `${taken.email} already has an account on this Tack`)

  // You become the person in the file with your email, keeping your password or token and staying signed in.
  const you = people.find((person) => String(person.email).toLowerCase() === user.email.toLowerCase())
  const yours = await db
    .prepare('SELECT password_hash AS passwordHash, token_hash AS tokenHash, session_version AS version FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ passwordHash: string | null; tokenHash: string | null; version: number }>()

  const insert = (table: string, row: Row) => {
    const columns = Object.keys(row)
    return db.prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).bind(...Object.values(row))
  }
  // shortcut: one statement a row in one batch, fine for thousands of rows; a Tack far past that could outgrow a D1
  // batch's time limit and would need loading in parts.
  const statements = [
    // A new Tack's own first project, and anything else left from before, makes way for the file's.
    ...tables.filter((table) => table !== 'users').map((table) => db.prepare(`DELETE FROM ${table}`)),
    ...(you ? [db.prepare('DELETE FROM users WHERE id = ?').bind(user.id)] : []),
    ...rows.flatMap(([table, list]) => list.map((row) => insert(table, row))),
    ...(you && yours
      ? [
          db
            .prepare('UPDATE users SET password_hash = ?, token_hash = ?, session_version = ? WHERE id = ?')
            .bind(yours.passwordHash, yours.tokenHash, yours.version, you.id),
        ]
      : []),
    // A trigger stamps a done issue as completed now; the file knows when.
    ...(rows.find(([table]) => table === 'issues')?.[1] ?? [])
      .filter((issue) => issue.completed_at)
      .map((issue) => db.prepare('UPDATE issues SET completed_at = ? WHERE number = ?').bind(issue.completed_at, issue.number)),
    // The Inbox triggers fire for every imported event; old history tells nobody anything new.
    db.prepare('DELETE FROM notifications'),
    db.prepare('DELETE FROM webhook_deliveries'),
    db.prepare('DELETE FROM email_deliveries'),
  ]
  try {
    await db.batch(statements)
  } catch (cause) {
    return error(400, `Couldn't import the file: ${(cause as Error).message}`)
  }
  // After the rows, so a file never exists without its row (Uploads in docs/data.md).
  for (const image of images) await env.UPLOADS.put(image.id, image.bytes, { httpMetadata: { contentType: image.type } })

  const count = (table: string) => rows.find(([name]) => name === table)?.[1].length ?? 0
  const imported = { issues: count('issues'), documents: count('documents'), people: count('users'), images: images.length }
  const bearer = request.headers.has('authorization')
  return Response.json(
    { imported },
    you && yours && !bearer
      ? { headers: { 'set-cookie': sessionCookie(await createSession(String(you.id), yours.version, env.SESSION_SECRET)) } }
      : {},
  )
}

export const backupRoutes: Route[] = [['GET', '/api/export', exportAll], ['POST', '/api/import', importAll], importRoute]
