// Issues from another tracker into one project of this Tack, beside what it already holds: Linear's CSV export, or a
// GitHub repository's issues with their comments and labels. Each source becomes a list of Incoming issues, and
// importIssues adds them: fresh keys in the project, labels merged by name, people matched to accounts where they can be.
import { getApp, github, GitHubError, installationToken } from '../github-app'
import { type Context, error, readJson, type Route, type User } from './table'

// Someone from the source: matched to an account by GitHub login, email or name; otherwise `label` names them in the text.
type Person = { label: string; login?: string; email?: string; name?: string }
type Comment = { author: Person | null; body: string; createdAt: string }
export type Incoming = {
  ref: string
  title: string
  description: string
  status: string
  priority: string
  createdAt: string
  completedAt: string | null
  dueDate: string | null
  author: Person | null
  assignee: Person | null
  labels: string[]
  parent: string | null
  source: string
  comments: Comment[]
}

const statuses = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled']
const priorities = ['none', 'urgent', 'high', 'medium', 'low']

const isoOr = (text: string | null | undefined, fallback: string) => {
  const time = text ? new Date(text).getTime() : NaN
  return Number.isNaN(time) ? fallback : new Date(time).toISOString()
}
const day = (text: string | null | undefined) => {
  const found = /^\d{4}-\d{2}-\d{2}/.exec(text ?? '')?.[0]
  return found && !Number.isNaN(Date.parse(found)) ? found : null
}

// RFC 4180: quoted fields may hold commas, doubled quotes and line breaks.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let at = text.charCodeAt(0) === 0xfeff ? 1 : 0; at < text.length; at++) {
    const char = text[at]!
    if (quoted) {
      if (char !== '"') field += char
      else if (text[at + 1] === '"') field += text[++at]
      else quoted = false
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[at + 1] === '\n') at++
      rows.push([...row, field])
      row = []
      field = ''
    } else field += char
  }
  rows.push([...row, field])
  return rows.filter((cells) => cells.some((cell) => cell.trim()))
}

const linearStatuses: Record<string, string> = {
  triage: 'backlog',
  backlog: 'backlog',
  todo: 'todo',
  'to do': 'todo',
  unstarted: 'todo',
  'in progress': 'in-progress',
  started: 'in-progress',
  'in review': 'in-review',
  done: 'done',
  completed: 'done',
  canceled: 'canceled',
  cancelled: 'canceled',
  duplicate: 'canceled',
}

// Linear's CSV export (Settings → Administration → Import / Export, or an issue view's Export): one row an issue, with
// a team's own status names, which fall back on its Completed, Canceled and Started dates. Answers the error instead
// when the file isn't one.
export function fromLinear(csv: string, now: string): Incoming[] | string {
  const [header, ...lines] = parseCsv(csv)
  const columns = (header ?? []).map((name) => name.trim().toLowerCase())
  if (!columns.includes('id') || !columns.includes('title')) return "That isn't a Linear CSV export: it needs ID and Title columns"
  return lines.map((cells) => {
    const get = (name: string) => cells[columns.indexOf(name)]?.trim() ?? ''
    const person = (text: string): Person | null => (text ? { label: text, email: text, name: text } : null)
    const named = linearStatuses[get('status').toLowerCase()]
    const status = named ?? (get('canceled') ? 'canceled' : get('completed') ? 'done' : get('started') ? 'in-progress' : 'backlog')
    const createdAt = isoOr(get('created'), now)
    const done = status === 'done' || status === 'canceled'
    return {
      ref: get('id'),
      title: get('title'),
      description: get('description'),
      status,
      priority: priorities.includes(get('priority').toLowerCase()) ? get('priority').toLowerCase() : 'none',
      createdAt,
      completedAt: done ? isoOr(get('completed') || get('canceled'), createdAt) : null,
      dueDate: day(get('due date')),
      author: person(get('creator')),
      assignee: person(get('assignee')),
      labels: get('labels').split(','),
      parent: get('parent issue') || null,
      source: `Linear ${get('id')}`,
      comments: [],
    }
  })
}

type GitHubIssue = {
  number: number
  title: string
  body: string | null
  html_url: string
  state: string
  state_reason?: string | null
  created_at: string
  closed_at: string | null
  user: { login: string } | null
  assignee: { login: string } | null
  labels: ({ name?: string } | string)[]
  pull_request?: unknown
}
type GitHubComment = { issue_url: string; body: string | null; created_at: string; user: { login: string } | null }

const gitHubPerson = (user: { login: string } | null): Person | null => (user ? { label: user.login, login: user.login } : null)

// A repository's issues (not its pull requests, which GitHub lists among them) with their comments, open ones as Todo
// and closed ones as Done, or Canceled when closed as not planned.
export function fromGitHub(repo: string, issues: GitHubIssue[], comments: GitHubComment[]): Incoming[] {
  const byIssue = new Map<string, Comment[]>()
  for (const comment of comments) {
    const number = comment.issue_url.split('/').pop()!
    if (comment.body?.trim()) {
      byIssue.set(number, [...(byIssue.get(number) ?? []), { author: gitHubPerson(comment.user), body: comment.body, createdAt: comment.created_at }])
    }
  }
  return issues
    .filter((issue) => !issue.pull_request)
    .map((issue) => {
      const closed = issue.state === 'closed'
      return {
        ref: String(issue.number),
        title: issue.title,
        description: issue.body ?? '',
        status: closed ? (issue.state_reason === 'not_planned' ? 'canceled' : 'done') : 'todo',
        priority: 'none',
        createdAt: issue.created_at,
        completedAt: closed ? issue.closed_at : null,
        dueDate: null,
        author: gitHubPerson(issue.user),
        assignee: gitHubPerson(issue.assignee),
        labels: issue.labels.map((label) => (typeof label === 'string' ? label : (label.name ?? ''))),
        parent: null,
        source: `[${repo}#${issue.number}](${issue.html_url})`,
        comments: byIssue.get(String(issue.number)) ?? [],
      }
    })
}

// Adds the issues to the project in one batch, oldest first so the newest lands on top. Each keeps its dates, and
// comments by someone with no account here are signed with their name in the text, posted as you. Answers how many.
export async function importIssues(db: D1Database, you: User, projectId: number, incoming: Incoming[], now: string) {
  type Account = { id: string; email: string; name: string; login: string | null }
  const accounts = (await db.prepare('SELECT id, lower(email) AS email, lower(name) AS name, lower(github_login) AS login FROM users').all<Account>())
    .results
  const match = (person: Person | null) =>
    person &&
    accounts.find(
      (account) =>
        (person.login && account.login === person.login.toLowerCase()) ||
        (person.email && account.email === person.email.toLowerCase()) ||
        (person.name && account.name === person.name.toLowerCase()),
    )?.id
  const sign = (person: Person | null, text: string) => (person && !match(person) ? `*${person.label} wrote:*\n\n${text}` : text)

  // Numbers are given here, not by AUTOINCREMENT, so parents and comments can point at them in the same batch. A Tack
  // that gets an issue between this read and the batch fails it, and the import can just run again.
  const { last } = (await db
    .prepare(
      "SELECT max(coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'issues'), 0), coalesce((SELECT max(number) FROM issues), 0)) AS last",
    )
    .first<{ last: number }>())!
  const sorted = incoming.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  const numbers = new Map(sorted.map((issue, index) => [issue.ref, last + 1 + index]))

  const statements: D1PreparedStatement[] = []
  let comments = 0
  for (const issue of sorted) {
    const number = numbers.get(issue.ref)!
    const createdAt = isoOr(issue.createdAt, now)
    const footer = `*Imported from ${issue.source}${issue.author && !match(issue.author) ? `, opened by ${issue.author.label}` : ''}*`
    statements.push(
      db
        .prepare(
          `INSERT INTO issues (number, title, description, status, priority, assignee_id, parent_number, due_date, project_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          number,
          issue.title.trim() || 'Untitled',
          issue.description.trim() ? `${issue.description.trim()}\n\n${footer}` : footer,
          statuses.includes(issue.status) ? issue.status : 'backlog',
          priorities.includes(issue.priority) ? issue.priority : 'none',
          match(issue.assignee) ?? null,
          (issue.parent && numbers.get(issue.parent)) ?? null,
          day(issue.dueDate),
          projectId,
          createdAt,
          createdAt,
        ),
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, created_at) VALUES (?, ?, 'created', ?)")
        .bind(number, match(issue.author) ?? you.id, createdAt),
    )
    for (const name of new Set(issue.labels.map((label) => label.trim()).filter(Boolean))) {
      statements.push(
        db.prepare('INSERT INTO labels (name) SELECT ?1 WHERE NOT EXISTS (SELECT 1 FROM labels WHERE name = ?1 COLLATE NOCASE)').bind(name),
        db
          .prepare('INSERT OR IGNORE INTO issue_labels (issue_number, label_name) SELECT ?, name FROM labels WHERE name = ? COLLATE NOCASE')
          .bind(number, name),
      )
    }
    for (const comment of issue.comments) {
      comments++
      statements.push(
        db
          .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, created_at) VALUES (?, ?, 'comment', ?, ?)")
          .bind(number, match(comment.author) ?? you.id, sign(comment.author, comment.body), isoOr(comment.createdAt, createdAt)),
      )
    }
    // A trigger stamps a done issue as completed now; the source knows when.
    if (issue.completedAt)
      statements.push(db.prepare('UPDATE issues SET completed_at = ? WHERE number = ?').bind(isoOr(issue.completedAt, createdAt), number))
  }
  // The Inbox triggers fire for every imported event; old history tells nobody anything new.
  const imported = `SELECT id FROM issue_events WHERE issue_number > ${last}`
  statements.push(
    db.prepare(`DELETE FROM webhook_deliveries WHERE event_id IN (${imported})`),
    db.prepare(`DELETE FROM email_deliveries WHERE event_id IN (${imported})`),
    db.prepare(`DELETE FROM notifications WHERE event_id IN (${imported})`),
  )
  // shortcut: one batch for the lot, fine for thousands of issues; far past that, D1's batch time limit means loading in parts.
  await db.batch(statements)
  return { issues: sorted.length, comments }
}

const repoName = /^[\w.-]+\/[\w.-]+$/

async function gitHubIssues(db: D1Database, env: Env, repo: string, token: string | undefined) {
  const api = env.GITHUB_API_URL || undefined
  if (!token) {
    // A repository Tack's GitHub App can read needs no token of yours.
    const app = await getApp(db)
    const linked = await db
      .prepare('SELECT installation_id AS installationId FROM github_repos WHERE full_name = ? COLLATE NOCASE')
      .bind(repo)
      .first<{ installationId: number }>()
    if (app && linked) token = await installationToken(app, linked.installationId, api)
  }
  // shortcut: every page in one request, a request a page; a repository past a few thousand issues and comments can hit
  // the Worker's subrequest limit or GitHub's unauthenticated 60 an hour, and would need importing in parts.
  const all = async <T>(path: string) => {
    const found: T[] = []
    for (let page = 1; ; page++) {
      const batch = await github<T[]>(`${path}&per_page=100&page=${page}`, { token, api })
      found.push(...batch)
      if (batch.length < 100) return found
    }
  }
  return fromGitHub(
    repo,
    await all<GitHubIssue>(`/repos/${repo}/issues?state=all&direction=asc`),
    await all<GitHubComment>(`/repos/${repo}/issues/comments?sort=created&direction=asc`),
  )
}

async function importFrom({ request, db, env, user, params }: Context) {
  const input = (await readJson(request)) as { project?: unknown; csv?: unknown; repo?: unknown; token?: unknown } | undefined
  // An id from Settings, a key from `pnpm backup`.
  const named = typeof input?.project === 'number' || typeof input?.project === 'string' ? input.project : null
  const project = await db.prepare('SELECT id FROM projects WHERE (id = ?1 OR key = upper(?1)) AND archived = 0').bind(named).first<{ id: number }>()
  if (!project) return error(400, 'project must name an open project, by id or key')
  const now = new Date().toISOString()

  let incoming: Incoming[] | string
  if (params[0] === 'linear') {
    if (typeof input?.csv !== 'string') return error(400, 'csv must be the text of a Linear CSV export')
    incoming = fromLinear(input.csv, now)
  } else {
    const repo =
      typeof input?.repo === 'string'
        ? input.repo
            .trim()
            .replace(/^https:\/\/github\.com\//, '')
            .replace(/\/$/, '')
        : ''
    if (!repoName.test(repo)) return error(400, 'repo must be a GitHub repository, like owner/name')
    const token = typeof input?.token === 'string' && input.token.trim() ? input.token.trim() : undefined
    try {
      incoming = await gitHubIssues(db, env, repo, token)
    } catch (cause) {
      if (!(cause instanceof GitHubError)) throw cause
      const notFound = cause.message === 'Not Found'
      return error(400, notFound ? `GitHub has no repository ${repo} that this can read. A private one needs a token.` : `GitHub: ${cause.message}`)
    }
  }
  if (typeof incoming === 'string') return error(400, incoming)
  if (!incoming.length) return error(400, 'There are no issues to import')
  try {
    return Response.json({ imported: await importIssues(db, user, project.id, incoming, now) })
  } catch (cause) {
    return error(400, `Couldn't import: ${(cause as Error).message}`)
  }
}

export const importRoute: Route = ['POST', /^\/api\/import\/(linear|github)$/, importFrom]
