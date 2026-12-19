import {
  SESSION_COOKIE,
  checkPassword,
  clearedSessionCookie,
  createSession,
  hashPassword,
  hashToken,
  newToken,
  readCookie,
  sessionCookie,
  verifySession,
} from './auth'
import { parseAccountPatch, parseEmail, parseNewAccount, parsePasswordChange } from './account-input'
import { parseDocumentPatch, parseNewDocument } from './document-input'
import { editProblem, editSql } from './edit'
import type { EventKind } from './events'
import { makeSignInLink, openSignInLink } from './agent-sign-in'
import { deliverWebhooks, isLocalHost, newWebhookSecret, parseWebhookUrl } from './agent-webhooks'
import { publicOrigin } from './github-app'
import { githubCallbacks, githubRoutes } from './github-routes'
import { githubWebhook } from './github-webhook'
import { keyOf, now } from './sql'
import { parseInboxUpdate } from './inbox'
import { type RelationRow, type RelationType, inverse, parseRelation, relationRow, relationsOf } from './relations'
import { handleMcp } from './mcp'
import { mentionsIn, questionOf, questionRoutes, withdrawAskedOf, withdrawnSince } from './questions'
import { sweepUploads } from './sweep-uploads'
import { MAX_UPLOAD_BYTES, checkUpload } from './uploads'
import {
  type IssueInput,
  labelColors,
  parseComment,
  parseIssuePatch,
  parseNewComment,
  parseNewIssue,
  parseLabelPatch,
  parseNewLabel,
  parseNewProject,
  parseProjectPatch,
  parseReaction,
} from './issue-input'

type IssueRow = {
  number: number
  title: string
  description: string
  status: string
  priority: string
  assigneeId: string | null
  parentNumber: number | null
  dueDate: string | null
  projectId: number
  sortOrder: number
  key: string
  createdAt: string
  updatedAt: string
  completedAt: string | null
  labels: string
  documents: string
  formerKeys: string
}

const selectIssues = `
  SELECT number, title, description, status, priority, assignee_id AS assigneeId, parent_number AS parentNumber, due_date AS dueDate,
    project_id AS projectId, sort_order AS sortOrder, ${keyOf('issues')} AS key, created_at AS createdAt, updated_at AS updatedAt, completed_at AS completedAt,
    (SELECT json_group_array(label_name) FROM issue_labels WHERE issue_number = issues.number) AS labels,
    (SELECT json_group_array(document_id) FROM issue_documents WHERE issue_number = issues.number) AS documents,
    (SELECT json_group_array(key) FROM issue_former_keys WHERE issue_number = issues.number) AS formerKeys
  FROM issues`

// A pull request's draft flag, its reviews (changes requested wins over approved, as on GitHub), each reviewer whose
// review stands (oldest first, as JSON, with the Tack person whose linked GitHub account it is) and the checks on its
// head commit: failing when the latest run of any check or any status failed, running while one hasn't finished,
// passing once there's any and all passed, else null. A rerun's newer run of a check replaces the older one. A
// reviewer is a bot as GitHub's review said (reviewer_bot).
const prColumns = (pr: string) => `${pr}.draft = 1 AS draft,
  (SELECT CASE WHEN max(state = 'changes_requested') THEN 'changes_requested' WHEN max(state = 'approved') THEN 'approved' END
    FROM pull_request_reviews WHERE repo = ${pr}.repo AND pr_number = ${pr}.number) AS review,
  (SELECT json_group_array(json_object('login', reviewer, 'state', state, 'bot', json(CASE WHEN reviewer_bot THEN 'true' ELSE 'false' END),
      'userId', (SELECT id FROM users WHERE github_id = reviewer_id)))
    FROM (SELECT * FROM pull_request_reviews WHERE repo = ${pr}.repo AND pr_number = ${pr}.number AND state <> 'dismissed' ORDER BY updated_at, reviewer_id)) AS reviewers,
  (SELECT CASE WHEN sum(failing) > 0 THEN 'failing' WHEN sum(running) > 0 THEN 'running' WHEN count(*) > 0 THEN 'passing' END FROM (
    SELECT conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure') AS failing, status <> 'completed' AS running
      FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${pr}.repo AND head_sha = ${pr}.head_sha GROUP BY name)
    UNION ALL SELECT state IN ('failure', 'error'), state = 'pending' FROM commit_statuses WHERE repo = ${pr}.repo AND sha = ${pr}.head_sha)) AS checks`

// Each check on a pull request's head commit, read by the same rules as `checks` (the latest run of each check, and the
// statuses), as JSON { name, state, url, startedAt, completedAt }: failing first, then running, then passing, by name.
const checkListOf = (
  pr: string,
) => `(SELECT json_group_array(json_object('name', name, 'state', state, 'url', url, 'startedAt', started_at, 'completedAt', completed_at))
  FROM (SELECT * FROM (
    SELECT name, CASE WHEN conclusion IN ('failure', 'timed_out', 'cancelled', 'action_required', 'startup_failure') THEN 'failing'
        WHEN status <> 'completed' THEN 'running' ELSE 'passing' END AS state, url, started_at, completed_at
      FROM check_runs WHERE id IN (SELECT max(id) FROM check_runs WHERE repo = ${pr}.repo AND head_sha = ${pr}.head_sha GROUP BY name)
    UNION ALL SELECT context, CASE WHEN state IN ('failure', 'error') THEN 'failing' WHEN state = 'pending' THEN 'running' ELSE 'passing' END, url, NULL, NULL
      FROM commit_statuses WHERE repo = ${pr}.repo AND sha = ${pr}.head_sha)
    ORDER BY CASE state WHEN 'failing' THEN 0 WHEN 'running' THEN 1 ELSE 2 END, name))`

// The Tack person whose linked GitHub account wrote a pull request (Preferences → Connections), or null.
const authorOf = (pr: string) => `(SELECT id FROM users WHERE github_login = ${pr}.author COLLATE NOCASE)`

// Only these columns can be written, so building SET from a parsed patch is safe.
const columns: Record<keyof IssueInput | 'sortOrder', string> = {
  title: 'title',
  description: 'description',
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee_id',
  parentNumber: 'parent_number',
  dueDate: 'due_date',
  sortOrder: 'sort_order',
}

// The changes an issue's activity records, by field, with the event kind each becomes.
const trackedFields: Partial<Record<keyof typeof columns, EventKind>> = {
  status: 'status',
  priority: 'priority',
  assigneeId: 'assignee',
  parentNumber: 'parent',
  dueDate: 'due-date',
}

// A comment's reactions, oldest first, as a JSON list of { emoji, userId }.
const reactionsOf = (id: string) =>
  `(SELECT json_group_array(json_object('emoji', emoji, 'userId', user_id)) FROM (SELECT emoji, user_id FROM comment_reactions WHERE event_id = ${id} ORDER BY created_at, rowid))`
const eventColumns = `id, kind, user_id AS userId, body, from_value AS "from", to_value AS "to", created_at AS createdAt, edited_at AS editedAt, parent_id AS parentId,
  mentions, ${reactionsOf('issue_events.id')} AS reactions, ${questionOf('issue_events.id')} AS question`
type EventRow = { kind: string; from: string | null; to: string | null; reactions: string; mentions: string | null; question: string | null }
// A labels event holds JSON lists of names, a parent event issue numbers or null, a project event project ids, a
// relation event relations as JSON { type, number } or null, a pull request event's (pr-merged, pr-linked, pr-closed, pr-moved, pr-review) to its pull request as JSON; every other
// value is plain text. Only comments carry reactions, mentions (the ids of the people they mention) and the question
// they ask, if any (questions.ts).
const toEvent = ({ reactions, mentions, question, ...row }: EventRow) =>
  row.kind === 'labels'
    ? { ...row, from: JSON.parse(row.from ?? '[]') as string[], to: JSON.parse(row.to ?? '[]') as string[] }
    : row.kind === 'parent' || row.kind === 'project' || row.kind === 'relation'
      ? { ...row, from: row.from && (JSON.parse(row.from) as unknown), to: row.to && (JSON.parse(row.to) as unknown) }
      : row.kind.startsWith('pr-')
        ? { ...row, to: JSON.parse(row.to!) as unknown }
        : row.kind === 'comment'
          ? {
              ...row,
              reactions: JSON.parse(reactions) as { emoji: string; userId: string }[],
              mentions: JSON.parse(mentions ?? '[]') as string[],
              question: question && (JSON.parse(question) as unknown),
            }
          : row

// Your notifications, each with its event and the issue it's on: the Inbox, and what MCP wait reports. where and binds
// narrow them past the user's own; order is ORDER BY's direction on the notification id, with any LIMIT.
const inboxItems = async (db: D1Database, userId: string, where: string, binds: unknown[], order: string) => {
  const { results } = await db
    .prepare(
      `SELECT notifications.id AS notificationId, reason, read_at AS readAt, archived_at AS archivedAt, ${keyOf('issues')} AS issueKey, issues.title AS issueTitle,
         issues.status AS issueStatus, event.*
       FROM notifications
       JOIN (SELECT issue_number AS issueNumber, ${eventColumns} FROM issue_events) AS event ON event.id = notifications.event_id
       JOIN issues ON issues.number = event.issueNumber
       WHERE notifications.user_id = ? ${where} ORDER BY notifications.id ${order}`,
    )
    .bind(userId, ...binds)
    .all<
      EventRow & {
        notificationId: number
        reason: string
        readAt: string | null
        archivedAt: string | null
        issueNumber: number
        issueKey: string
        issueTitle: string
        issueStatus: string
      }
    >()
  return results.map(({ notificationId, reason, readAt, archivedAt, issueNumber, issueKey, issueTitle, issueStatus, ...event }) => ({
    id: notificationId,
    reason,
    readAt,
    archivedAt,
    issue: { number: issueNumber, key: issueKey, title: issueTitle, status: issueStatus },
    event: toEvent(event),
  }))
}

const documentColumns =
  'id, title, content, icon, color, author_id AS authorId, last_edited_by AS lastEditedBy, created_at AS createdAt, updated_at AS updatedAt'
const selectDocuments = `SELECT ${documentColumns} FROM documents`

const selectRelations = 'SELECT issue_number AS issueNumber, related_number AS relatedNumber, kind FROM issue_relations'

// relations: the rows that name this issue, and maybe others.
const toIssue = (row: IssueRow, relations: RelationRow[]) => ({
  ...row,
  labels: JSON.parse(row.labels) as string[],
  documents: JSON.parse(row.documents) as number[],
  formerKeys: JSON.parse(row.formerKeys) as string[],
  relations: relationsOf(relations, row.number),
})

const error = (status: number, message: string) => Response.json({ error: message }, { status })

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

async function getIssue(db: D1Database, number: number) {
  const [issue, relations] = await db.batch<unknown>([
    db.prepare(`${selectIssues} WHERE number = ?`).bind(number),
    db.prepare(`${selectRelations} WHERE ? IN (issue_number, related_number)`).bind(number),
  ])
  const row = issue!.results[0] as IssueRow | undefined
  return row && toIssue(row, relations!.results as RelationRow[])
}

type User = { id: string; email: string; name: string; avatarUrl: string | null }
const userColumns = 'id, email, name, avatar_url AS avatarUrl'

// Checks a file sent as the raw request body and stores it: the URL it's served at, or the error to answer.
async function storeUpload(request: Request, env: Env, userId: string): Promise<string | Response> {
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD_BYTES) return error(413, 'Images can be up to 10 MB')
  const bytes = new Uint8Array(await request.arrayBuffer())
  const checked = checkUpload(bytes)
  if (!checked.ok) return error(checked.status, checked.error)
  const id = crypto.randomUUID()
  // The row first: a row whose file never arrived is swept like any other, a file with no row would never be.
  await env.DB.prepare('INSERT INTO uploads (id, uploaded_by) VALUES (?, ?)').bind(id, userId).run()
  await env.UPLOADS.put(id, bytes, { httpMetadata: { contentType: checked.type }, customMetadata: { uploadedBy: userId } })
  return `/api/uploads/${id}`
}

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
      .prepare(`SELECT ${userColumns}, password_hash AS passwordHash, session_version AS sessionVersion FROM users WHERE email = ?`)
      .bind(email.trim())
      .first<User & { passwordHash: string | null; sessionVersion: number }>()
    if (!(await checkPassword(password, user?.passwordHash ?? null)) || !user) return error(401, 'Wrong email or password')
    const { passwordHash: _, sessionVersion, ...signedIn } = user
    return Response.json(signedIn, { headers: { 'set-cookie': await sessionCookieFor(env, user.id, sessionVersion) } })
  }
  if (path === '/api/logout' && request.method === 'POST') {
    return new Response(null, { status: 204, headers: { 'set-cookie': clearedSessionCookie } })
  }
  // An agent's token (migration 0023). A wrong one is refused outright rather than falling back to a cookie.
  const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (bearer) {
    const agent = await db
      .prepare(`SELECT ${userColumns} FROM users WHERE token_hash = ?`)
      .bind(await hashToken(bearer))
      .first<User>()
    return agent ?? error(401, "That token isn't valid")
  }
  const session = await verifySession(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET)
  // Looked up on every request, so deleting a user, or bumping their session version, signs them out at once.
  const user =
    session &&
    (await db.prepare(`SELECT ${userColumns} FROM users WHERE id = ? AND session_version = ?`).bind(session.userId, session.version).first<User>())
  return user || (await devUser(request, env)) || error(401, 'Sign in first')
}

// Makes an account with no session: the first one, while nobody can sign in, or one from an invite. Both also take
// over an account that can't sign in yet (a person with no password, never an agent) at the same email.
async function signUpRoutes(request: Request, env: Env, path: string): Promise<Response | null> {
  const db = env.DB
  const nobodyCanSignIn = 'NOT EXISTS (SELECT 1 FROM users WHERE password_hash IS NOT NULL)'
  if (path === '/api/setup' && request.method === 'GET') {
    const { needed } = (await db.prepare(`SELECT ${nobodyCanSignIn} AS needed`).first<{ needed: number }>())!
    return Response.json({ needed: needed === 1 })
  }
  const invite = path.match(/^\/api\/join\/([^/]+)$/)
  if (invite && request.method === 'GET') {
    const found = await db
      .prepare(`SELECT email FROM invites WHERE token_hash = ? AND expires_at > ${now}`)
      .bind(await hashToken(decodeURIComponent(invite[1]!)))
      .first()
    return found ? Response.json(found) : error(404, 'This invite has expired or was taken back. Ask for a new one.')
  }
  if (!((path === '/api/setup' || path === '/api/join') && request.method === 'POST')) return null

  // Sign-in's limit, per IP: each try costs a password hash.
  const ip = request.headers.get('cf-connecting-ip') ?? 'local'
  if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return error(429, 'Too many attempts. Wait a minute and try again.')
  const body = await readJson(request)
  const account = parseNewAccount(body)
  if (!account.ok) return error(400, account.error)
  const { name, password } = account.value
  const claim = `ON CONFLICT (email) DO UPDATE SET name = excluded.name, password_hash = excluded.password_hash
    WHERE users.password_hash IS NULL AND users.is_agent = 0
    RETURNING ${userColumns}, session_version AS sessionVersion`

  let created: (User & { sessionVersion: number }) | null
  if (path === '/api/setup') {
    const email = parseEmail(body)
    if (!email.ok) return error(400, email.error)
    // One statement, so two people setting up at once can't both get in.
    created = await db
      .prepare(`INSERT INTO users (id, email, name, password_hash) SELECT ?, ?, ?, ? WHERE ${nobodyCanSignIn} ${claim}`)
      .bind(crypto.randomUUID(), email.value.email, name, await hashPassword(password))
      .first()
    if (!created) return error(409, 'Tack is already set up. Sign in instead.')
  } else {
    const { token } = (body ?? {}) as { token?: unknown }
    if (typeof token !== 'string') return error(400, 'token is required')
    const tokenHash = await hashToken(token)
    created = await db
      .prepare(
        `INSERT INTO users (id, email, name, password_hash) SELECT ?, email, ?, ? FROM invites WHERE token_hash = ? AND expires_at > ${now} ${claim}`,
      )
      .bind(crypto.randomUUID(), name, await hashPassword(password), tokenHash)
      .first()
    // No row: no such invite, or its email got an account that can sign in since.
    if (!created) return error(404, 'This invite has expired or was taken back. Ask for a new one.')
    await db.prepare('DELETE FROM invites WHERE token_hash = ?').bind(tokenHash).run()
  }
  const { sessionVersion, ...signedIn } = created
  return Response.json(signedIn, { status: 201, headers: { 'set-cookie': await sessionCookieFor(env, created.id, sessionVersion) } })
}

const sessionCookieFor = async (env: Env, userId: string, version: number) => sessionCookie(await createSession(userId, version, env.SESSION_SECRET))

// Bumps the user's session version, which signs out every cookie they hold, and gives this browser a new one.
// A new password hash, when given, is saved in the same UPDATE.
async function signOutOthers(env: Env, userId: string, passwordHash: string | null = null) {
  const { sessionVersion } = (await env.DB.prepare(
    `UPDATE users SET password_hash = coalesce(?, password_hash), session_version = session_version + 1
     WHERE id = ? RETURNING session_version AS sessionVersion`,
  )
    .bind(passwordHash, userId)
    .first<{ sessionVersion: number }>())!
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookieFor(env, userId, sessionVersion) } })
}

// Local dev skips sign-in: when DEV_AUTO_SIGN_IN holds an email (cloudflare.config.ts sets it only under `pnpm dev`),
// a request with no session counts as that user. Only on a localhost address, so it does nothing on a deployed Worker.
async function devUser(request: Request, env: Env) {
  if (!localDev(request, env)) return null
  return env.DB.prepare(`SELECT ${userColumns} FROM users WHERE email = ?`).bind(env.DEV_AUTO_SIGN_IN).first<User>()
}

const localDev = (request: Request, env: Env) => !!env.DEV_AUTO_SIGN_IN && isLocalHost(new URL(request.url).hostname)

async function labelsExist(db: D1Database, names: string[]) {
  if (names.length === 0) return true
  const found = await db
    .prepare(`SELECT count(*) AS n FROM labels WHERE name IN (${names.map(() => '?').join(', ')})`)
    .bind(...names)
    .first<{ n: number }>()
  return found?.n === names.length
}

async function documentsExist(db: D1Database, ids: number[]) {
  if (ids.length === 0) return true
  const found = await db
    .prepare(`SELECT count(*) AS n FROM documents WHERE id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .first<{ n: number }>()
  return found?.n === ids.length
}

// Why `parent` can't be the parent of issue `child` (absent for a new issue), or null when it can: it must be an
// issue, and neither the child nor one of the child's sub-issues, so following parents never loops.
async function parentProblem(db: D1Database, parent: number | null | undefined, child?: number) {
  if (parent === null || parent === undefined) return null
  const { results } = await db
    .prepare(
      `WITH RECURSIVE up (number) AS (SELECT number FROM issues WHERE number = ?
         UNION SELECT parent_number FROM issues JOIN up USING (number) WHERE parent_number IS NOT NULL)
       SELECT number FROM up`,
    )
    .bind(parent)
    .all<{ number: number }>()
  if (results.length === 0) return 'parentNumber is not an issue'
  return results.some((row) => row.number === child) ? "parentNumber can't be the issue itself or one of its sub-issues" : null
}

const userExists = async (db: D1Database, id: string | null | undefined) =>
  !id || (await db.prepare('SELECT 1 FROM users WHERE id = ?').bind(id).first()) !== null

const projectExists = async (db: D1Database, id: number | undefined) =>
  id === undefined || (await db.prepare('SELECT 1 FROM projects WHERE id = ?').bind(id).first()) !== null

const selectProjects = `SELECT id, name, key, archived, (SELECT json_group_array(key) FROM project_former_keys WHERE project_id = projects.id) AS formerKeys
  FROM projects`
type ProjectRow = { id: number; name: string; key: string; archived: number; formerKeys: string }
const toProject = (row: ProjectRow) => ({ ...row, archived: row.archived === 1, formerKeys: JSON.parse(row.formerKeys) as string[] })
const getProject = async (db: D1Database, id: number) => {
  const row = await db.prepare(`${selectProjects} WHERE id = ?`).bind(id).first<ProjectRow>()
  return row && toProject(row)
}

// A key is taken when another project has it or had it, or an issue once had a key under it (WEB-3 lives on as a
// former key after its project was deleted), unless that issue's key came from this project: a project can take its
// own old key back. Its numbers are never reused, so its new keys can't name an issue that moved away.
const keyTaken = async (db: D1Database, key: string, projectId: number | null = null) =>
  (await db
    .prepare(
      `SELECT 1 FROM projects WHERE key = ?1 AND id IS NOT ?2
       UNION ALL SELECT 1 FROM project_former_keys WHERE key = ?1 AND project_id IS NOT ?2
       UNION ALL SELECT 1 FROM issue_former_keys WHERE substr(key, 1, length(?1) + 1) = ?1 || '-'
         AND NOT EXISTS (SELECT 1 FROM projects WHERE key = ?1 AND id IS ?2 UNION ALL SELECT 1 FROM project_former_keys WHERE key = ?1 AND project_id IS ?2)`,
    )
    .bind(key, projectId)
    .first()) !== null

const keyTakenMessage = (key: string) => `The key ${key} is taken: another project has it or once had it`

// Issues need a project to go to, so the last open one can't be archived or deleted.
const lastOpenProject = async (db: D1Database, id: number) =>
  (await db.prepare('SELECT 1 FROM projects WHERE archived = 0 AND id <> ?').bind(id).first()) === null

async function handleApi(request: Request, env: Env, path: string): Promise<Response> {
  if (path === '/api/health') return Response.json({ ok: true })

  // GitHub's deliveries carry no session: the signature over their exact bytes shows they came from GitHub.
  if (path === '/api/github/webhook' && request.method === 'POST') return githubWebhook(request, env)

  // Fails closed: without the secret nobody can sign in, and every other route stays locked.
  if (!env.SESSION_SECRET) return error(503, "Sign-in isn't set up on this server")
  const callback = await githubCallbacks(request, env, path)
  if (callback) return callback
  const signUp = await signUpRoutes(request, env, path)
  if (signUp) return signUp
  const signInCode = path.match(/^\/api\/sign-in\/([^/]+)$/)
  if (signInCode && request.method === 'GET') return openSignInLink(request, env.DB, signInCode[1]!, env.SESSION_SECRET)
  const user = await authenticate(request, env, path)
  if (user instanceof Response) return user
  // Here, not in route(): the MCP tools call route(), and a link is for an agent's own token, never a tool.
  if (path === '/api/agent-sign-in' && request.method === 'POST') return makeSignInLink(request, env.DB, user.id, publicOrigin(request))
  if (path === '/api/mcp') {
    // The pull-request tool shows once GitHub has sent Tack a pull request.
    const github = !!(await env.DB.prepare('SELECT 1 FROM pull_requests LIMIT 1').first())
    return handleMcp(request, user, (call) => route(call, env, new URL(call.url).pathname, user), github)
  }
  return route(request, env, path, user)
}

// Every route that needs someone signed in, answered as that user. The MCP tools call it too, so they go through the
// same checks and record the same activity as the app.
async function route(request: Request, env: Env, path: string, user: User): Promise<Response> {
  const db = env.DB

  if (path === '/api/session') return Response.json(user)

  if (path === '/api/account' && request.method === 'PATCH') {
    const parsed = parseAccountPatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { name = user.name, avatarUrl = user.avatarUrl } = parsed.value
    const updated = await db
      .prepare(`UPDATE users SET name = ?, avatar_url = ? WHERE id = ? RETURNING ${userColumns}`)
      .bind(name, avatarUrl, user.id)
      .first<User>()
    return Response.json(updated)
  }

  // Your picture as the raw request body, stored as any upload is (the sweep keeps it while it's someone's picture);
  // the answer is you, as PATCH /api/account answers. Not through that route's body: avatarUrl there is an https link.
  if (path === '/api/account/avatar' && request.method === 'POST') {
    const stored = await storeUpload(request, env, user.id)
    if (stored instanceof Response) return stored
    return Response.json(
      await db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ? RETURNING ${userColumns}`).bind(stored, user.id).first<User>(),
    )
  }

  if (path === '/api/account/password' && request.method === 'POST') {
    // Sign-in's limit, keyed by account: a stolen session can't guess the password faster than the login page can.
    if (!(await env.LOGIN_LIMIT.limit({ key: `password:${user.id}` })).success) {
      return error(429, 'Too many attempts. Wait a minute and try again.')
    }
    const parsed = parsePasswordChange(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const stored = await db
      .prepare('SELECT password_hash AS passwordHash FROM users WHERE id = ?')
      .bind(user.id)
      .first<{ passwordHash: string | null }>()
    // 403, not 401: the app treats any 401 as signed out.
    if (!(await checkPassword(parsed.value.currentPassword, stored?.passwordHash ?? null))) {
      return error(403, 'Your current password is wrong.')
    }
    return signOutOthers(env, user.id, await hashPassword(parsed.value.newPassword))
  }

  if (path === '/api/account/sign-out-others' && request.method === 'POST') return signOutOthers(env, user.id)

  // Agents (migration 0024), invites (0026) and GitHub (0027), managed from Settings by people only: a token can't make
  // accounts or tokens, or change the GitHub link.
  if (/^\/api\/(agents|invites|github)(\/|$)/.test(path)) {
    const isAgent = await db.prepare('SELECT is_agent AS isAgent FROM users WHERE id = ?').bind(user.id).first<{ isAgent: number }>()
    if (isAgent?.isAgent) {
      const what = path.startsWith('/api/agents') ? 'manage agents' : path.startsWith('/api/invites') ? 'invite people' : 'change the GitHub link'
      return error(403, `Agents can't ${what}`)
    }
  }

  const github = await githubRoutes(request, env, path, user)
  if (github) return github

  const inviteColumns = 'id, email, invited_by AS invitedBy, created_at AS createdAt, expires_at AS expiresAt'
  if (path === '/api/invites' && request.method === 'GET') {
    return Response.json((await db.prepare(`SELECT ${inviteColumns} FROM invites ORDER BY created_at DESC`).all()).results)
  }

  // A link for one email, good for 7 days, answered once with its token. The same email again gets a new link and
  // the old one stops working. An email whose account can already sign in (or an agent's) is a 409.
  if (path === '/api/invites' && request.method === 'POST') {
    const parsed = parseEmail(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { email } = parsed.value
    const taken = await db.prepare('SELECT 1 FROM users WHERE email = ? AND (password_hash IS NOT NULL OR is_agent = 1)').bind(email).first()
    if (taken) return error(409, `${email} already has an account`)
    const token = newToken()
    const invite = await db
      .prepare(
        `INSERT INTO invites (id, email, token_hash, invited_by, expires_at) VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'))
         ON CONFLICT (email) DO UPDATE SET token_hash = excluded.token_hash, invited_by = excluded.invited_by,
           created_at = excluded.created_at, expires_at = excluded.expires_at
         RETURNING ${inviteColumns}`,
      )
      .bind(crypto.randomUUID(), email, await hashToken(token), user.id)
      .first()
    return Response.json({ invite, token }, { status: 201 })
  }

  const invitePath = path.match(/^\/api\/invites\/([^/]+)$/)
  if (invitePath && request.method === 'DELETE') {
    const deleted = await db.prepare('DELETE FROM invites WHERE id = ? RETURNING id').bind(invitePath[1]).first()
    return deleted ? new Response(null, { status: 204 }) : error(404, 'No such invite')
  }

  if (path === '/api/agents' && request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT id, name, avatar_url AS avatarUrl, token_hash IS NOT NULL AS connected, webhook_url AS webhookUrl, created_at AS createdAt
         FROM users WHERE is_agent = 1 ORDER BY name`,
      )
      .all<{ connected: number }>()
    return Response.json(results.map((agent) => ({ ...agent, connected: agent.connected === 1 })))
  }

  if (path === '/api/agents' && request.method === 'POST') {
    // The same rule as a person's own name.
    const parsed = parseAccountPatch({ name: ((await readJson(request)) as { name?: unknown } | undefined)?.name })
    if (!parsed.ok) return error(400, parsed.error)
    const id = crypto.randomUUID()
    const token = newToken()
    // An agent never signs in with a password, so its email only has to be unique: .invalid is reserved for that.
    const agent = await db
      .prepare(
        `INSERT INTO users (id, email, name, is_agent, token_hash) VALUES (?, ?, ?, 1, ?)
         RETURNING id, name, avatar_url AS avatarUrl, created_at AS createdAt`,
      )
      .bind(id, `${id}@agents.invalid`, parsed.value.name, await hashToken(token))
      .first()
    return Response.json({ agent: { ...agent, connected: true }, token }, { status: 201 })
  }

  // A new token replaces the agent's old one (POST), or the agent loses its token (DELETE) and stays as a person.
  // Either bumps its session version, which signs out its browser sessions (worker/agent-sign-in.ts).
  const agentToken = path.match(/^\/api\/agents\/([^/]+)\/token$/)
  if (agentToken && (request.method === 'POST' || request.method === 'DELETE')) {
    const token = request.method === 'POST' ? newToken() : null
    const changed = await db
      .prepare('UPDATE users SET token_hash = ?, session_version = session_version + 1 WHERE id = ? AND is_agent = 1 RETURNING id')
      .bind(token && (await hashToken(token)), agentToken[1])
      .first()
    if (!changed) return error(404, 'No such agent')
    return token ? Response.json({ token }) : new Response(null, { status: 204 })
  }

  // An agent's webhook (migration 0029): a new URL gets a new secret, answered once; DELETE turns it off.
  const agentWebhook = path.match(/^\/api\/agents\/([^/]+)\/webhook$/)
  if (agentWebhook && (request.method === 'PUT' || request.method === 'DELETE')) {
    let url: string | null = null
    if (request.method === 'PUT') {
      const parsed = parseWebhookUrl(await readJson(request), localDev(request, env))
      if (!parsed.ok) return error(400, parsed.error)
      url = parsed.value.url
    }
    const secret = url && newWebhookSecret()
    const changed = await db
      .prepare('UPDATE users SET webhook_url = ?, webhook_secret = ? WHERE id = ? AND is_agent = 1 RETURNING id')
      .bind(url, secret, agentWebhook[1])
      .first()
    if (!changed) return error(404, 'No such agent')
    return url ? Response.json({ webhookUrl: url, secret }) : new Response(null, { status: 204 })
  }

  // An agent's picture, set by a person as the raw request body and stored as your own picture is (POST), or taken
  // away (DELETE). The answer is the agent, as GET /api/agents lists it. An agent sets its own with /api/account/avatar.
  const agentAvatar = path.match(/^\/api\/agents\/([^/]+)\/avatar$/)
  if (agentAvatar && (request.method === 'POST' || request.method === 'DELETE')) {
    const id = agentAvatar[1]!
    // Checked first, so an upload for no agent isn't stored.
    if (!(await db.prepare('SELECT 1 FROM users WHERE id = ? AND is_agent = 1').bind(id).first())) return error(404, 'No such agent')
    const stored = request.method === 'POST' ? await storeUpload(request, env, user.id) : null
    if (stored instanceof Response) return stored
    const agent = await db
      .prepare(
        `UPDATE users SET avatar_url = ? WHERE id = ? AND is_agent = 1
         RETURNING id, name, avatar_url AS avatarUrl, token_hash IS NOT NULL AS connected, webhook_url AS webhookUrl, created_at AS createdAt`,
      )
      .bind(stored, id)
      .first<{ connected: number }>()
    return Response.json({ ...agent, connected: agent?.connected === 1 })
  }

  // Everyone in the workspace for Settings → Members. An agent's email is a placeholder, so it has none here.
  if (path === '/api/members' && request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT id, name, CASE WHEN is_agent = 1 THEN NULL ELSE email END AS email, avatar_url AS avatarUrl, is_agent AS agent,
           coalesce(password_hash, token_hash) IS NOT NULL AS canSignIn, created_at AS createdAt
         FROM users ORDER BY is_agent, name`,
      )
      .all<{ agent: number; canSignIn: number }>()
    return Response.json(results.map((member) => ({ ...member, agent: member.agent === 1, canSignIn: member.canSignIn === 1 })))
  }

  // Deletes an account: it's signed out at once, its issues go unassigned and its Inbox and reactions go with it.
  // Its comments, activity and documents stay, shown as by "Someone". Not yourself, and never with an agent's token.
  const memberPath = path.match(/^\/api\/members\/([^/]+)$/)
  if (memberPath && request.method === 'DELETE') {
    const id = memberPath[1]!
    const isAgent = await db.prepare('SELECT is_agent AS isAgent FROM users WHERE id = ?').bind(user.id).first<{ isAgent: number }>()
    if (isAgent?.isAgent) return error(403, "Agents can't delete accounts")
    if (id === user.id) return error(400, "You can't delete your own account")
    const results = await db.batch([
      db.prepare('UPDATE issues SET assignee_id = NULL WHERE assignee_id = ?').bind(id),
      db.prepare('DELETE FROM notifications WHERE user_id = ?').bind(id),
      db.prepare('DELETE FROM comment_reactions WHERE user_id = ?').bind(id),
      db.prepare('DELETE FROM users WHERE id = ? RETURNING id').bind(id),
      withdrawAskedOf(db, id, user.id),
    ])
    if (results[3]!.results.length === 0) return error(404, 'No such account')
    return new Response(null, { status: 204 })
  }

  if (path === '/api/issues' && request.method === 'GET') {
    const [issues, labels, users, relations, projects] = await db.batch<unknown>([
      db.prepare(`${selectIssues} ORDER BY number`),
      db.prepare('SELECT name, color FROM labels ORDER BY name'),
      db.prepare('SELECT id, name, avatar_url AS avatarUrl, is_agent AS agent FROM users ORDER BY name'),
      db.prepare(selectRelations),
      db.prepare(`${selectProjects} ORDER BY id`),
    ])
    const rows = relations!.results as RelationRow[]
    return Response.json({
      issues: (issues!.results as IssueRow[]).map((row) => toIssue(row, rows)),
      labels: labels!.results,
      users: (users!.results as { agent: number }[]).map((user) => ({ ...user, agent: user.agent === 1 })),
      projects: (projects!.results as ProjectRow[]).map(toProject),
    })
  }

  if (path === '/api/issues' && request.method === 'POST') {
    const parsed = parseNewIssue(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const {
      title,
      description,
      status,
      priority,
      assigneeId,
      parentNumber,
      dueDate,
      projectId,
      sortOrder,
      labels = [],
      documents = [],
    } = parsed.value
    if (!(await userExists(db, assigneeId))) return error(400, 'assigneeId is not a user')
    if (!(await projectExists(db, projectId))) return error(400, 'projectId is not a project')
    const parentError = await parentProblem(db, parentNumber)
    if (parentError) return error(400, parentError)
    if (!(await labelsExist(db, labels))) return error(400, 'labels must name existing labels')
    if (!(await documentsExist(db, documents))) return error(400, 'documents must name existing documents')
    // One batch is one transaction, so the newest issue is the one it just inserted.
    const newest = '(SELECT max(number) FROM issues)'
    // Without a project, the first open one. Its number in the project comes from migration 0013's trigger, and without a
    // place, migration 0021's trigger puts it above every other issue.
    const [created] = await db.batch<{ number: number }>([
      db
        .prepare(
          `INSERT INTO issues (title, description, status, priority, assignee_id, parent_number, due_date, sort_order, project_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, coalesce(?, (SELECT min(id) FROM projects WHERE archived = 0))) RETURNING number`,
        )
        .bind(title, description, status, priority, assigneeId, parentNumber, dueDate, sortOrder ?? null, projectId ?? null),
      db.prepare(`INSERT INTO issue_events (issue_number, user_id, kind) VALUES (${newest}, ?, 'created')`).bind(user.id),
      ...labels.map((name) => db.prepare(`INSERT INTO issue_labels (issue_number, label_name) VALUES (${newest}, ?)`).bind(name)),
      ...documents.map((id) => db.prepare(`INSERT INTO issue_documents (issue_number, document_id) VALUES (${newest}, ?)`).bind(id)),
    ])
    return Response.json(await getIssue(db, created!.results[0]!.number), { status: 201 })
  }

  const match = path.match(/^\/api\/issues\/(\d+)$/)
  if (match && request.method === 'GET') {
    const issue = await getIssue(db, Number(match[1]))
    return issue ? Response.json(issue) : error(404, 'No such issue')
  }
  if (match && request.method === 'PATCH') {
    const parsed = parseIssuePatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { labels, documents, projectId, edit, addLabels, removeLabels, ...patch } = parsed.value
    if (!(await userExists(db, patch.assigneeId))) return error(400, 'assigneeId is not a user')
    if (!(await projectExists(db, projectId))) return error(400, 'projectId is not a project')
    if (labels && !(await labelsExist(db, labels))) return error(400, 'labels must name existing labels')
    if (addLabels && !(await labelsExist(db, addLabels))) return error(400, 'addLabels must name existing labels')
    if (documents && !(await documentsExist(db, documents))) return error(400, 'documents must name existing documents')
    const number = Number(match[1])
    const parentError = await parentProblem(db, patch.parentNumber, number)
    if (parentError) return error(400, parentError)
    // The edit goes first, on its own: one that can't apply (old not there once, or too long) changes nothing else.
    if (edit) {
      const sql = editSql('description', edit, 10_000)
      const edited = await db
        .prepare(`UPDATE issues SET description = ${sql.text}, updated_at = ${now} WHERE number = ?3 AND ${sql.applies} RETURNING number`)
        .bind(edit.old ?? null, edit.new, number)
        .first()
      if (!edited) {
        const problem = await editProblem(db, 'issues WHERE number', 'description', number, edit, 10_000)
        return problem ? error(400, problem) : error(404, 'No such issue')
      }
      if (Object.keys(parsed.value).length === 1) return Response.json(await getIssue(db, number))
    }
    const fields = Object.entries(patch) as [keyof typeof columns, unknown][]
    const set = fields.map(([field]) => `${columns[field]} = ?`)
    // A move in Manual ordering isn't an edit: a patch of sortOrder alone leaves updated_at, so renumbering a group
    // doesn't reshuffle the list ordered by last updated.
    if (Object.keys(parsed.value).some((field) => field !== 'sortOrder')) set.push(`updated_at = ${now}`)
    // Each change is recorded before the UPDATE runs, so it reads the old value; a field set to what it was records nothing.
    const events = [
      ...fields.flatMap(([field, value]) => {
        const kind = trackedFields[field]
        if (!kind) return []
        const column = columns[field]
        return [
          db
            .prepare(
              `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
               SELECT number, ?, ?, ${column}, ? FROM issues WHERE number = ? AND ${column} IS NOT ?`,
            )
            .bind(user.id, kind, value, number, value),
        ]
      }),
      // The new set: the one sent, or the current one with addLabels added and then removeLabels taken off.
      ...(labels || addLabels || removeLabels
        ? [
            db
              .prepare(
                `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
                 SELECT * FROM (
                   SELECT number, ?, 'labels',
                     (SELECT json_group_array(label_name) FROM (SELECT label_name FROM issue_labels WHERE issue_number = issues.number ORDER BY label_name)) AS old_labels,
                     ${
                       labels
                         ? '?'
                         : `(SELECT json_group_array(name) FROM (SELECT label_name AS name FROM issue_labels WHERE issue_number = issues.number
                              UNION SELECT value FROM json_each(?) EXCEPT SELECT value FROM json_each(?) ORDER BY name))`
                     } AS new_labels
                   FROM issues WHERE number = ?
                 ) WHERE old_labels IS NOT new_labels`,
              )
              .bind(
                user.id,
                ...(labels ? [JSON.stringify([...labels].sort())] : [JSON.stringify(addLabels ?? []), JSON.stringify(removeLabels ?? [])]),
                number,
              ),
          ]
        : []),
    ]
    // A move, recorded first so the event reads the old project. Migration 0013's trigger keeps the old key and numbers
    // the issue in its new project; key_number is cleared in the same UPDATE so the old number can't clash with an
    // issue already in that project.
    const move =
      projectId === undefined
        ? []
        : [
            db
              .prepare(
                `INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value)
                 SELECT number, ?, 'project', project_id, ? FROM issues WHERE number = ? AND project_id IS NOT ?`,
              )
              .bind(user.id, projectId, number, projectId),
            db
              .prepare('UPDATE issues SET project_id = ?, key_number = NULL WHERE number = ? AND project_id IS NOT ?')
              .bind(projectId, number, projectId),
          ]
    // One batch runs as one transaction, so the label set never ends up half replaced.
    const [updated] = (
      await db.batch([
        ...move,
        ...events,
        db.prepare(`UPDATE issues SET ${set.join(', ')} WHERE number = ? RETURNING number`).bind(...fields.map(([, value]) => value), number),
        ...(labels
          ? [
              db.prepare('DELETE FROM issue_labels WHERE issue_number = ?').bind(number),
              ...labels.map((name) =>
                db.prepare('INSERT INTO issue_labels (issue_number, label_name) SELECT number, ? FROM issues WHERE number = ?').bind(name, number),
              ),
            ]
          : []),
        ...(addLabels ?? []).map((name) =>
          db
            .prepare('INSERT OR IGNORE INTO issue_labels (issue_number, label_name) SELECT number, ? FROM issues WHERE number = ?')
            .bind(name, number),
        ),
        ...(removeLabels
          ? [
              db
                .prepare('DELETE FROM issue_labels WHERE issue_number = ? AND label_name IN (SELECT value FROM json_each(?))')
                .bind(number, JSON.stringify(removeLabels)),
            ]
          : []),
        ...(documents
          ? [
              db.prepare('DELETE FROM issue_documents WHERE issue_number = ?').bind(number),
              ...documents.map((id) =>
                db.prepare('INSERT INTO issue_documents (issue_number, document_id) SELECT number, ? FROM issues WHERE number = ?').bind(id, number),
              ),
            ]
          : []),
      ])
    ).slice(move.length + events.length)
    if (updated!.results.length === 0) return error(404, 'No such issue')
    return Response.json(await getIssue(db, number))
  }

  // Sets how two issues relate (PUT, with the type as it reads from the first), or takes the relation away (DELETE).
  // A pair has at most one relation, so setting one replaces any other. Both issues record the change, and the
  // answer is both issues.
  const relation = path.match(/^\/api\/issues\/(\d+)\/relations\/(\d+)$/)
  if (relation && (request.method === 'PUT' || request.method === 'DELETE')) {
    const [number, other] = [Number(relation[1]), Number(relation[2])]
    let type: RelationType | null = null
    if (request.method === 'PUT') {
      const parsed = parseRelation(await readJson(request))
      if (!parsed.ok) return error(400, parsed.error)
      type = parsed.value
    }
    if (number === other) return error(400, "An issue can't be related to itself")
    const found = await db.prepare('SELECT count(*) AS n FROM issues WHERE number IN (?, ?)').bind(number, other).first<{ n: number }>()
    if (found?.n !== 2) return error(404, 'No such issue')
    const pair = 'min(issue_number, related_number) = min(?1, ?2) AND max(issue_number, related_number) = max(?1, ?2)'
    const old = await db.prepare(`${selectRelations} WHERE ${pair}`).bind(number, other).first<RelationRow>()
    const before = old ? relationsOf([old], number)[0]!.type : null
    if (before !== type) {
      const json = (to: number, value: RelationType | null) => value && JSON.stringify({ type: value, number: to })
      const record = (issue: number, to: number, from: RelationType | null, next: RelationType | null) =>
        db
          .prepare("INSERT INTO issue_events (issue_number, user_id, kind, from_value, to_value) VALUES (?, ?, 'relation', ?, ?)")
          .bind(issue, user.id, json(to, from), json(to, next))
      const row = type && relationRow(number, type, other)
      await db.batch([
        record(number, other, before, type),
        record(other, number, before && inverse[before], type && inverse[type]),
        db.prepare(`DELETE FROM issue_relations WHERE ${pair}`).bind(number, other),
        ...(row
          ? [
              db
                .prepare('INSERT INTO issue_relations (issue_number, related_number, kind) VALUES (?, ?, ?)')
                .bind(row.issueNumber, row.relatedNumber, row.kind),
            ]
          : []),
        db.prepare(`UPDATE issues SET updated_at = ${now} WHERE number IN (?, ?)`).bind(number, other),
      ])
    }
    return Response.json([await getIssue(db, number), await getIssue(db, other)])
  }

  const activity = path.match(/^\/api\/issues\/(\d+)\/activity$/)
  if (activity && request.method === 'GET') {
    const { results } = await db
      .prepare(`SELECT ${eventColumns} FROM issue_events WHERE issue_number = ? ORDER BY id`)
      .bind(Number(activity[1]))
      .all<EventRow>()
    return Response.json(results.map(toEvent))
  }

  // The pull requests that mention the issue now, most recently updated first; fixes when the PR moves it.
  const pulls = path.match(/^\/api\/issues\/(\d+)\/pull-requests$/)
  if (pulls && request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT pull_requests.repo, number, title, url, state, author, ${authorOf('pull_requests')} AS authorId, ${prColumns('pull_requests')}, link.moves AS fixes,
           ${checkListOf('pull_requests')} AS checkList
         FROM pull_requests JOIN issue_pull_requests AS link ON link.repo = pull_requests.repo AND link.pr_number = pull_requests.number
         WHERE link.issue_number = ? ORDER BY pull_requests.updated_at DESC, number DESC`,
      )
      .bind(Number(pulls[1]))
      .all<{ draft: number; reviewers: string; fixes: number; checkList: string }>()
    return Response.json(
      results.map((pr) => ({
        ...pr,
        draft: pr.draft === 1,
        reviewers: JSON.parse(pr.reviewers) as unknown,
        fixes: pr.fixes === 1,
        checkList: JSON.parse(pr.checkList) as unknown,
      })),
    )
  }

  // The commits pushed to a branch whose message mentions the issue, newest first.
  const commitsPath = path.match(/^\/api\/issues\/(\d+)\/commits$/)
  if (commitsPath && request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT commits.repo, commits.sha, message, url, author, (SELECT id FROM users WHERE github_login = commits.author COLLATE NOCASE) AS authorId,
           pushed_at AS pushedAt FROM commits JOIN issue_commits AS link ON link.repo = commits.repo AND link.sha = commits.sha
         WHERE link.issue_number = ? ORDER BY pushed_at DESC LIMIT 50`,
      )
      .bind(Number(commitsPath[1]))
      .all()
    return Response.json(results)
  }

  // The Reviews page: the 300 pull requests GitHub changed last, from every repository, each with the issues it mentions.
  if (path === '/api/pull-requests' && request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT pr.repo, pr.number, pr.title, pr.url, pr.state, pr.author, ${authorOf('pr')} AS authorId, ${prColumns('pr')}, pr.updated_at AS updatedAt,
           (SELECT json_group_array(link.issue_number) FROM issue_pull_requests AS link WHERE link.repo = pr.repo AND link.pr_number = pr.number) AS issues
         FROM pull_requests AS pr ORDER BY pr.updated_at DESC, pr.number DESC LIMIT 300`,
      )
      .all<{ issues: string; draft: number; reviewers: string }>()
    return Response.json(
      results.map((pr) => ({
        ...pr,
        draft: pr.draft === 1,
        reviewers: JSON.parse(pr.reviewers) as unknown,
        issues: JSON.parse(pr.issues) as number[],
      })),
    )
  }

  // The newest comments and replies holding ?q= anywhere in their Markdown, for ⌘K, which checks their words itself.
  // shortcut: LIKE ignores case for ASCII only and scans every comment; move to an FTS5 table if search gets slow.
  if (path === '/api/comments' && request.method === 'GET') {
    const query = new URL(request.url).searchParams.get('q')?.trim() ?? ''
    if (!query) return Response.json([])
    const { results } = await db
      .prepare(
        "SELECT issue_number AS issueNumber, body FROM issue_events WHERE kind = 'comment' AND body LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT 50",
      )
      .bind(`%${query.replace(/[\\%_]/g, '\\$&')}%`)
      .all()
    return Response.json(results)
  }

  const questions = await questionRoutes(request, db, path, user)
  if (questions) return questions

  const comments = path.match(/^\/api\/issues\/(\d+)\/comments$/)
  if (comments && request.method === 'POST') {
    const parsed = parseNewComment(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { body, parentId } = parsed.value
    // A reply's parent must be a comment on the same issue that isn't a reply itself.
    const created = await db
      .prepare(
        `INSERT INTO issue_events (issue_number, user_id, kind, body, parent_id, mentions)
         SELECT number, ?, 'comment', ?, ?, ? FROM issues WHERE number = ? AND (
           ? IS NULL OR EXISTS (
             SELECT 1 FROM issue_events AS parent
             WHERE parent.id = ? AND parent.issue_number = issues.number AND parent.kind = 'comment' AND parent.parent_id IS NULL
           )
         )
         RETURNING ${eventColumns}`,
      )
      .bind(user.id, body, parentId, await mentionsIn(db, body), Number(comments[1]), parentId, parentId)
      .first<EventRow>()
    return created ? Response.json(toEvent(created), { status: 201 }) : error(404, parentId ? 'No such comment to reply to' : 'No such issue')
  }

  // Only your own comments can be edited or deleted.
  const comment = path.match(/^\/api\/issues\/(\d+)\/comments\/(\d+)$/)
  // A question's comment keeps mentioning the person asked through an edit.
  const askedOf = async (id: number) =>
    (await db.prepare('SELECT asked_of AS id FROM questions WHERE comment_id = ?').bind(id).all<{ id: string }>()).results.map((row) => row.id)
  if (comment && request.method === 'PATCH') {
    const parsed = parseComment(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const updated = await db
      .prepare(
        `UPDATE issue_events SET body = ?, mentions = ?, edited_at = ${now} WHERE id = ? AND issue_number = ? AND kind = 'comment' AND user_id = ?
         RETURNING ${eventColumns}`,
      )
      .bind(parsed.value, await mentionsIn(db, parsed.value, await askedOf(Number(comment[2]))), Number(comment[2]), Number(comment[1]), user.id)
      .first<EventRow>()
    return updated ? Response.json(toEvent(updated)) : error(404, 'No such comment of yours')
  }
  if (comment && request.method === 'DELETE') {
    const id = Number(comment[2])
    const yours = "id = ? AND issue_number = ? AND kind = 'comment' AND user_id = ?"
    // Deleting a comment deletes its replies with it, then every reaction left without its comment.
    const [, deleted] = await db.batch([
      db
        .prepare(`DELETE FROM issue_events WHERE parent_id = ? AND EXISTS (SELECT 1 FROM issue_events WHERE ${yours})`)
        .bind(id, id, Number(comment[1]), user.id),
      db.prepare(`DELETE FROM issue_events WHERE ${yours} RETURNING id`).bind(id, Number(comment[1]), user.id),
      db.prepare('DELETE FROM comment_reactions WHERE event_id NOT IN (SELECT id FROM issue_events)'),
    ])
    return deleted!.results.length > 0 ? new Response(null, { status: 204 }) : error(404, 'No such comment of yours')
  }

  // Toggles your reaction on anyone's comment, and answers with the comment's reactions.
  const reaction = path.match(/^\/api\/issues\/(\d+)\/comments\/(\d+)\/reactions$/)
  if (reaction && request.method === 'POST') {
    const parsed = parseReaction(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const id = Number(reaction[2])
    const exists = await db
      .prepare("SELECT 1 FROM issue_events WHERE id = ? AND issue_number = ? AND kind = 'comment'")
      .bind(id, Number(reaction[1]))
      .first()
    if (!exists) return error(404, 'No such comment')
    // Removes your reaction if it is there, and adds it if the removal changed nothing.
    await db.batch([
      db.prepare('DELETE FROM comment_reactions WHERE event_id = ? AND user_id = ? AND emoji = ? RETURNING emoji').bind(id, user.id, parsed.value),
      db.prepare('INSERT INTO comment_reactions (event_id, user_id, emoji) SELECT ?, ?, ? WHERE changes() = 0').bind(id, user.id, parsed.value),
    ])
    const row = await db
      .prepare(`SELECT ${reactionsOf('?')} AS reactions`)
      .bind(id)
      .first<{ reactions: string }>()
    return Response.json(JSON.parse(row!.reactions))
  }

  // Your notifications, newest first, each with its event and the issue it's on. The client groups them by issue.
  if (path === '/api/inbox' && request.method === 'GET') {
    // ?today= is the browser's own day: Tack stores no time zone, so only the caller knows which day it is for them.
    // Each open issue assigned to you that is due by then records, once per due date, that it reached it; the
    // notify_event trigger puts that in your Inbox. Asking again records nothing new.
    const day = new URL(request.url).searchParams.get('today')
    if (day !== null) {
      // The same days a due date can be.
      if (!parseIssuePatch({ dueDate: day }).ok) return error(400, 'today must be a date like 2026-12-31')
      await db
        .prepare(
          `INSERT INTO issue_events (issue_number, kind, to_value)
           SELECT number, 'due', due_date FROM issues
           WHERE assignee_id = ? AND due_date <= ? AND status NOT IN ('done', 'canceled')
             AND NOT EXISTS (SELECT 1 FROM issue_events WHERE issue_number = issues.number AND kind = 'due' AND to_value = issues.due_date)`,
        )
        .bind(user.id, day)
        .run()
    }
    return Response.json(await inboxItems(db, user.id, '', [], 'DESC LIMIT 300'))
  }

  // What reached your Inbox after a cursor, oldest first, and the questions you asked that someone else withdrew since:
  // what the MCP tool wait (TCK-37) waits for. The cursor is "<notification id>~<time>"; without one, everything after
  // your latest own event, so what came since you last acted. ?issue=<number> narrows both to one issue.
  if (path === '/api/inbox/new' && request.method === 'GET') {
    const params = new URL(request.url).searchParams
    const issue = params.has('issue') ? Number(params.get('issue')) : null
    const cursor = /^(\d+)~(.+)$/.exec(params.get('after') ?? '')
    if (issue !== null && !Number.isInteger(issue)) return error(400, 'issue must be an issue number')
    if (params.has('after') && !cursor) return error(400, 'Not a cursor that wait answered')
    const onIssue = issue === null ? '' : 'AND issue_number = ?'
    // Read before the rest, so whatever lands meanwhile comes now or next time, never neither.
    const clock = (await db
      .prepare(`SELECT ${now} AS now, coalesce((SELECT max(id) FROM notifications WHERE user_id = ?), 0) AS latest`)
      .bind(user.id)
      .first<{ now: string; latest: number }>())!
    const own = cursor
      ? null
      : await db
          .prepare(`SELECT id, created_at AS at FROM issue_events WHERE user_id = ? ${onIssue} ORDER BY id DESC LIMIT 1`)
          .bind(...[user.id, issue].filter((value) => value !== null))
          .first<{ id: number; at: string }>()
    const items = await inboxItems(
      db,
      user.id,
      `AND ${cursor ? 'notifications.id' : 'notifications.event_id'} > ? ${issue === null ? '' : 'AND event.issueNumber = ?'}`,
      [cursor ? Number(cursor[1]) : (own?.id ?? 0), ...(issue === null ? [] : [issue])],
      'ASC LIMIT 50',
    )
    const withdrawn = await withdrawnSince(db, user.id, cursor ? cursor[2]! : (own?.at ?? ''), issue)
    const last = items.at(-1)?.id ?? (cursor ? Number(cursor[1]) : clock.latest)
    return Response.json({ items, withdrawn, cursor: `${last}~${clock.now}` })
  }

  // Marks everything you were told about these issues read, or unread.
  if (path === '/api/inbox' && request.method === 'PATCH') {
    const parsed = parseInboxUpdate(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    await db
      .prepare(
        `UPDATE notifications SET read_at = CASE WHEN ? THEN coalesce(read_at, ${now}) END
         WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number IN (SELECT value FROM json_each(?)))`,
      )
      .bind(parsed.value.read ? 1 : 0, user.id, JSON.stringify(parsed.value.issues))
      .run()
    return new Response(null, { status: 204 })
  }

  // Archives everything you were told about an issue (PUT), marking it read, or brings it back to the Inbox (DELETE).
  const archive = path.match(/^\/api\/inbox\/archived\/(\d+)$/)
  if (archive && (request.method === 'PUT' || request.method === 'DELETE')) {
    await db
      .prepare(
        request.method === 'PUT'
          ? `UPDATE notifications SET archived_at = coalesce(archived_at, ${now}), read_at = coalesce(read_at, ${now})
             WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)`
          : 'UPDATE notifications SET archived_at = NULL WHERE user_id = ? AND event_id IN (SELECT id FROM issue_events WHERE issue_number = ?)',
      )
      .bind(user.id, Number(archive[1]))
      .run()
    return new Response(null, { status: 204 })
  }

  if (path === '/api/labels' && request.method === 'POST') {
    const parsed = parseNewLabel(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { name } = parsed.value
    if (await db.prepare('SELECT 1 FROM labels WHERE name = ? COLLATE NOCASE').bind(name).first()) {
      return error(409, `There's already a label called ${name}`)
    }
    // Without a color, take the one fewest labels use, so new labels spread over the palette.
    const color =
      parsed.value.color ??
      (
        await db
          .prepare(
            `SELECT value AS color FROM json_each(?) LEFT JOIN labels ON labels.color = value
             GROUP BY value ORDER BY count(labels.name), json_each.key LIMIT 1`,
          )
          .bind(JSON.stringify(labelColors))
          .first<{ color: string }>()
      )?.color
    const created = await db.prepare('INSERT INTO labels (name, color) VALUES (?, ?) RETURNING name, color').bind(name, color).first()
    return Response.json(created, { status: 201 })
  }

  const labelPath = path.match(/^\/api\/labels\/([^/]+)$/)
  if (labelPath && (request.method === 'PATCH' || request.method === 'DELETE')) {
    let name = ''
    try {
      name = decodeURIComponent(labelPath[1]!)
    } catch {}
    const label = await db.prepare('SELECT name, color FROM labels WHERE name = ?').bind(name).first<{ name: string; color: string }>()
    if (!label) return error(404, 'Label not found')
    if (request.method === 'DELETE') {
      // D1 enforces foreign keys, so issue_labels' ON DELETE CASCADE takes the label off its issues.
      await db.prepare('DELETE FROM labels WHERE name = ?').bind(name).run()
      return new Response(null, { status: 204 })
    }
    const parsed = parseLabelPatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { name: to = name, color = label.color } = parsed.value
    if (to !== name && (await db.prepare('SELECT 1 FROM labels WHERE name = ? COLLATE NOCASE AND name <> ?').bind(to, name).first())) {
      return error(409, `There's already a label called ${to}`)
    }
    // labels.name is the key issue_labels points at, with no ON UPDATE, so a rename adds the new label, moves the links
    // and drops the old one, in one batch. The activity's past label events keep the old name.
    await db.batch(
      to === name
        ? [db.prepare('UPDATE labels SET color = ? WHERE name = ?').bind(color, name)]
        : [
            db.prepare('INSERT INTO labels (name, color) VALUES (?, ?)').bind(to, color),
            db.prepare('UPDATE issue_labels SET label_name = ? WHERE label_name = ?').bind(to, name),
            db.prepare('DELETE FROM labels WHERE name = ?').bind(name),
          ],
    )
    return Response.json({ name: to, color })
  }

  if (path === '/api/projects' && request.method === 'POST') {
    const parsed = parseNewProject(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const { name, key } = parsed.value
    if (await keyTaken(db, key)) return error(409, keyTakenMessage(key))
    const created = await db.prepare('INSERT INTO projects (name, key) VALUES (?, ?) RETURNING id').bind(name, key).first<{ id: number }>()
    return Response.json(await getProject(db, created!.id), { status: 201 })
  }

  const projectPath = path.match(/^\/api\/projects\/(\d+)$/)
  // Renames, rekeys, archives or unarchives a project. A new key renames its issues' keys too (they're built from it),
  // so their old keys and its own go to the former keys that keep old links working; taking an old key back drops
  // those that are current again.
  if (projectPath && request.method === 'PATCH') {
    const parsed = parseProjectPatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    const id = Number(projectPath[1])
    const project = await getProject(db, id)
    if (!project) return error(404, 'No such project')
    const { name, key, archived } = parsed.value
    const rekey = key !== undefined && key !== project.key
    if (rekey && (await keyTaken(db, key, id))) return error(409, keyTakenMessage(key))
    if (archived && !project.archived && (await lastOpenProject(db, id))) return error(409, "The last open project can't be archived")
    await db.batch([
      ...(rekey
        ? [
            db
              .prepare(
                "INSERT OR REPLACE INTO issue_former_keys (key, issue_number) SELECT ? || '-' || key_number, number FROM issues WHERE project_id = ?",
              )
              .bind(project.key, id),
            db.prepare('INSERT OR REPLACE INTO project_former_keys (key, project_id) VALUES (?, ?)').bind(project.key, id),
            db.prepare('DELETE FROM project_former_keys WHERE key = ?').bind(key),
            db.prepare("DELETE FROM issue_former_keys WHERE key IN (SELECT ? || '-' || key_number FROM issues WHERE project_id = ?)").bind(key, id),
          ]
        : []),
      db
        .prepare('UPDATE projects SET name = coalesce(?, name), key = coalesce(?, key), archived = coalesce(?, archived) WHERE id = ?')
        .bind(name ?? null, key ?? null, archived === undefined ? null : Number(archived), id),
    ])
    return Response.json(await getProject(db, id))
  }

  // Only a project with no issues can go; one with issues can be archived instead. Keys its issues had before they
  // moved away stay in issue_former_keys, so keyTaken keeps those reserved.
  if (projectPath && request.method === 'DELETE') {
    const id = Number(projectPath[1])
    if (!(await getProject(db, id))) return error(404, 'No such project')
    if (await db.prepare('SELECT 1 FROM issues WHERE project_id = ?').bind(id).first())
      return error(409, 'Only a project with no issues can be deleted; archive it instead')
    if (await lastOpenProject(db, id)) return error(409, "The last open project can't be deleted")
    await db.batch([
      db.prepare('DELETE FROM project_former_keys WHERE project_id = ?').bind(id),
      db.prepare('DELETE FROM projects WHERE id = ?').bind(id),
    ])
    return new Response(null, { status: 204 })
  }

  // A file as the raw request body; the answer is the URL it's served at.
  if (path === '/api/uploads' && request.method === 'POST') {
    const stored = await storeUpload(request, env, user.id)
    return stored instanceof Response ? stored : Response.json({ url: stored }, { status: 201 })
  }

  // `cf dev` has no way to fire the Cron Trigger, so under `pnpm dev` on localhost this runs the sweep now. Elsewhere
  // it's a 404 like any unknown route.
  if (path === '/api/dev/sweep-uploads' && request.method === 'POST' && (await devUser(request, env))) {
    return Response.json({ deleted: await sweepUploads(env, Date.now()) })
  }

  // Private like every other route: only signed-in people see uploads. An id never changes what it holds.
  const upload = path.match(/^\/api\/uploads\/([0-9a-f-]{36})$/)
  if (upload && request.method === 'GET') {
    const object = await env.UPLOADS.get(upload[1]!)
    if (!object) return error(404, 'No such upload')
    const headers = new Headers({
      'cache-control': 'private, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      etag: object.httpEtag,
    })
    object.writeHttpMetadata(headers)
    return new Response(object.body, { headers })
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
  if (document && request.method === 'GET') {
    const found = await db.prepare(`${selectDocuments} WHERE id = ?`).bind(Number(document[1])).first()
    return found ? Response.json(found) : error(404, 'No such document')
  }

  if (document && request.method === 'PATCH') {
    const parsed = parseDocumentPatch(await readJson(request))
    if (!parsed.ok) return error(400, parsed.error)
    // Only the parsed fields, whose names are DocumentInput's own, end up in SET. ?1 and ?2 are the edit's.
    const { edit, ...change } = parsed.value
    const fields = Object.entries(change)
    const sql = edit && editSql('content', edit, 100_000)
    const set = [...fields.map(([field], i) => `${field} = ?${i + 3}`), ...(sql ? [`content = ${sql.text}`] : [])]
    const id = Number(document[1])
    const updated = await db
      .prepare(
        `UPDATE documents SET ${set.join(', ')}, last_edited_by = ?${fields.length + 3}, updated_at = ${now}
         WHERE id = ?${fields.length + 4}${sql ? ` AND ${sql.applies}` : ''} RETURNING ${documentColumns}`,
      )
      .bind(edit?.old ?? null, edit?.new ?? null, ...fields.map(([, value]) => value), user.id, id)
      .first()
    if (updated) return Response.json(updated)
    const problem = edit && (await editProblem(db, 'documents WHERE id', 'content', id, edit, 100_000))
    return problem ? error(400, problem) : error(404, 'No such document')
  }

  if (document && request.method === 'DELETE') {
    const id = Number(document[1])
    const [deleted] = await db.batch([
      db.prepare('DELETE FROM documents WHERE id = ? RETURNING id').bind(id),
      db.prepare('DELETE FROM issue_documents WHERE document_id = ?').bind(id),
    ])
    return deleted!.results.length > 0 ? new Response(null, { status: 204 }) : error(404, 'No such document')
  }

  return error(404, 'Not found')
}

export default {
  // ctx is absent only when a test calls fetch directly; then nothing is delivered.
  async fetch(request, env, ctx?: ExecutionContext) {
    const path = new URL(request.url).pathname
    if (!path.startsWith('/api/')) return new Response('Not found', { status: 404 })
    try {
      const response = await handleApi(request, env, path)
      // After the write committed, without making the person wait; a delivery that fails never fails the change.
      if (request.method !== 'GET' && request.method !== 'HEAD') ctx?.waitUntil(deliverWebhooks(env, publicOrigin(request)))
      return response
    } catch (cause) {
      // A D1 error or a bug: Workers Logs keeps the details, the app gets the same { error } shape as any other failure.
      console.error(`${request.method} ${path} failed`, cause)
      return error(500, 'Something went wrong on the server. Try again.')
    }
  },
  async scheduled(controller, env) {
    await sweepUploads(env, controller.scheduledTime)
    // Checks and statuses only matter on a pull request's head commit; a month untouched, they're on an old one.
    const month = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 days')"
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM check_runs WHERE updated_at < ${month}`),
      env.DB.prepare(`DELETE FROM commit_statuses WHERE updated_at < ${month}`),
    ])
  },
} satisfies ExportedHandler<Env>
