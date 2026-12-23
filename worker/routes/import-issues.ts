// Issues from another tracker into one project of this Tack, beside what it already holds: Linear's CSV export, or a
// GitHub repository's issues with their comments and labels. Each source becomes a list of Incoming issues, and
// importIssues adds them: fresh keys in the project, labels merged by name, people matched to accounts where they can be.
import { getApp, github, GitHubError, installationToken } from '../github-app'
import { type IssueInput, isDay, priorities } from '../issue-input'
import { maxDescription, maxLabel, maxTitle } from '../limits'
import { refuseWhen, retryRefused } from '../refuse'
import { fold, length, visible } from '../text'
import { isPathDots, labelNames } from './labels'
import { type Context, error, readJson, type Route, type User } from './table'

// Someone from the source: matched to an account by GitHub login, email or name; otherwise `label` names them in the text.
type Person = { label: string; login?: string; email?: string; name?: string }
type Comment = { author: Person | null; body: string; createdAt: string }
type Incoming = {
  ref: string
  title: string
  description: string
  status: IssueInput['status']
  priority: IssueInput['priority']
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

const isoOr = (text: string | null | undefined, fallback: string) => {
  const time = text ? new Date(text).getTime() : NaN
  return Number.isNaN(time) ? fallback : new Date(time).toISOString()
}
const day = (text: string | null | undefined) => {
  const found = text?.slice(0, 10)
  return isDay(found) ? found : null
}

// RFC 4180: quoted fields may hold commas, doubled quotes and line breaks.
function parseCsv(text: string): string[][] {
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

const linearStatuses = new Map<string, IssueInput['status']>(
  Object.entries({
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
  } as const),
)

// Linear's CSV export (Settings → Administration → Import / Export, or an issue view's Export): one row an issue, with
// a team's own status names, which fall back on its Completed, Canceled and Started dates. Answers the error instead
// when the file isn't one.
function fromLinear(csv: string, now: string): Incoming[] | string {
  const [header, ...lines] = parseCsv(csv)
  const columns = (header ?? []).map((name) => name.trim().toLowerCase())
  if (!columns.includes('id') || !columns.includes('title')) return "That isn't a Linear CSV export: it needs ID and Title columns"
  const ids = lines.map((cells) => cells[columns.indexOf('id')]?.trim() ?? '')
  if (ids.includes('')) return 'An issue in the file has no ID'
  const twice = ids.find((id, index) => ids.indexOf(id) < index)
  if (twice) return `The file has ${twice} twice: each issue needs its own ID`
  return lines.map((cells) => {
    const get = (name: string) => cells[columns.indexOf(name)]?.trim() ?? ''
    const person = (text: string): Person | null => (text ? { label: text, email: text, name: text } : null)
    const named = linearStatuses.get(get('status').toLowerCase())
    const status = named ?? (get('canceled') ? 'canceled' : get('completed') ? 'done' : get('started') ? 'in-progress' : 'backlog')
    const createdAt = isoOr(get('created'), now)
    const done = status === 'done' || status === 'canceled'
    return {
      ref: get('id'),
      title: get('title'),
      description: get('description'),
      status,
      priority: priorities.find((one) => one === get('priority').toLowerCase()) ?? 'none',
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
function fromGitHub(repo: string, issues: GitHubIssue[], comments: GitHubComment[]): Incoming[] {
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

// What the triggers fill for every imported event; old history tells nobody anything new, so an import empties them again.
export const outboxes = ['webhook_deliveries', 'email_deliveries', 'notifications']

// What the app's own forms allow (worker/issue-input.ts): anything past it couldn't be saved again after an edit.
const maxComment = 10_000
const maxLabels = 20
const cut = (text: string, max: number) => (length(text) > max ? `${[...text].slice(0, max - 1).join('')}…` : text)

// A text in parts of at most max characters, each ending where a paragraph, a line or a word does when one ends in its
// second half.
export function split(text: string, max: number): string[] {
  const parts: string[] = []
  let rest = [...text]
  while (rest.length > max) {
    const head = rest.slice(0, max).join('')
    const end = ['\n\n', '\n', ' '].map((mark) => head.lastIndexOf(mark)).find((at) => at > head.length / 2) ?? head.length
    parts.push(head.slice(0, end).trimEnd())
    rest = [...(head.slice(end) + rest.slice(max).join('')).replace(/^(\s*\n| )/, '')]
  }
  return [...parts, rest.join('')].filter(Boolean)
}

// The issue made to fit: nothing is dropped, so what a field can't hold goes on in the description, and what that can't
// hold in comments after it.
function fitted(issue: Incoming, footer: string) {
  const clean = (text: string) => text.replaceAll('\0', '').trim()
  const title = clean(issue.title)
  const names = new Map<string, string>()
  const extra: string[] = []
  for (const label of issue.labels.map(clean).filter(visible)) {
    const name = cut(label, maxLabel)
    if (names.has(fold(name))) continue
    if (names.size < maxLabels && !isPathDots(name)) names.set(fold(name), name)
    else extra.push(label)
  }
  const text = [length(title) > maxTitle && title, clean(issue.description), extra.length > 0 && `Also labeled: ${extra.join(', ')}`]
    .filter(Boolean)
    .join('\n\n')
  const end = cut(footer, 500)
  const [first, ...more] = split(text, maxDescription - length(end) - 2)
  return {
    title: visible(title) ? cut(title, maxTitle) : 'Untitled',
    description: first ? `${first}\n\n${end}` : end,
    continued: more.flatMap((part) => split(`*The description, continued:*\n\n${part}`, maxComment)),
    labels: names,
  }
}

// Each issue's parent in the source, by ref: none when it isn't in the source, or when its parents lead back to it.
function parentsOf(incoming: Incoming[]) {
  const parents = new Map(incoming.map((issue) => [issue.ref, issue.parent]))
  const loops = (ref: string) => {
    const seen = new Set<string>()
    for (let at = parents.get(ref); at && !seen.has(at); at = parents.get(at)) {
      if (at === ref) return true
      seen.add(at)
    }
    return false
  }
  return new Map(incoming.map(({ ref, parent }) => [ref, parent && parents.has(parent) && !loops(ref) ? parent : null]))
}

// Adds the issues to the project in one batch, oldest first so the newest lands on top. Each keeps its dates, and
// comments by someone with no account here are signed with their name in the text, posted as you. Answers how many.
async function importIssues(db: D1Database, you: User, projectId: number, incoming: Incoming[], now: string) {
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

  // Numbers are given here, not by AUTOINCREMENT, so parents and comments can point at them in the same batch, which
  // refuses when an issue or a label was added since these reads.
  const lastNumber = "max(coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'issues'), 0), coalesce((SELECT max(number) FROM issues), 0))"
  const { last } = (await db.prepare(`SELECT ${lastNumber} AS last`).first<{ last: number }>())!
  const { all, unchanged } = await labelNames(db)
  const labels = new Map(all.map((name) => [fold(name), name]))
  const parents = parentsOf(incoming)
  const sorted = incoming.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  const numbers = new Map(sorted.map((issue, index) => [issue.ref, last + 1 + index]))

  const statements: D1PreparedStatement[] = [refuseWhen(db, `${lastNumber} IS NOT ?`, last), unchanged]
  let comments = 0
  for (const issue of sorted) {
    const number = numbers.get(issue.ref)!
    const createdAt = isoOr(issue.createdAt, now)
    const footer = `*Imported from ${issue.source}${issue.author && !match(issue.author) ? `, opened by ${issue.author.label}` : ''}*`
    const { title, description, continued, labels: named } = fitted(issue, footer)
    const parent = parents.get(issue.ref)
    statements.push(
      db
        .prepare(
          `INSERT INTO issues (number, title, description, status, priority, assignee_id, parent_number, due_date, project_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          number,
          title,
          description,
          issue.status,
          issue.priority,
          match(issue.assignee) ?? null,
          (parent && numbers.get(parent)) ?? null,
          issue.dueDate,
          projectId,
          createdAt,
          createdAt,
        ),
      db
        .prepare("INSERT INTO issue_events (issue_number, user_id, kind, created_at) VALUES (?, ?, 'created', ?)")
        .bind(number, match(issue.author) ?? you.id, createdAt),
    )
    for (const [folded, name] of named) {
      if (!labels.has(folded)) {
        labels.set(folded, name)
        statements.push(db.prepare('INSERT INTO labels (name) VALUES (?)').bind(name))
      }
      statements.push(db.prepare('INSERT INTO issue_labels (issue_number, label_name) VALUES (?, ?)').bind(number, labels.get(folded)))
    }
    const addComment = (author: Person | null, body: string, at: string) =>
      statements.push(
        db
          .prepare("INSERT INTO issue_events (issue_number, user_id, kind, body, created_at) VALUES (?, ?, 'comment', ?, ?)")
          .bind(number, match(author) ?? you.id, body, at),
      )
    for (const part of continued) addComment(issue.author, part, createdAt)
    for (const comment of issue.comments) {
      const body = comment.body.replaceAll('\0', '').trim()
      if (!visible(body)) continue
      comments++
      for (const part of split(sign(comment.author, body), maxComment)) addComment(comment.author, part, isoOr(comment.createdAt, createdAt))
    }
    // A trigger stamps a done issue as completed now; the source knows when.
    if (issue.completedAt)
      statements.push(db.prepare('UPDATE issues SET completed_at = ? WHERE number = ?').bind(isoOr(issue.completedAt, createdAt), number))
  }
  statements.push(
    ...outboxes.map((table) => db.prepare(`DELETE FROM ${table} WHERE event_id IN (SELECT id FROM issue_events WHERE issue_number > ?)`).bind(last)),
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
  const issues = incoming
  return Response.json({ imported: await retryRefused(() => importIssues(db, user, project.id, issues, now)) })
}

export const importRoute: Route = ['POST', /^\/api\/import\/(linear|github)$/, importFrom]
