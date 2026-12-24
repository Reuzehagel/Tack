// The MCP server at /api/mcp: an agent reads and changes issues, comments and documents as the user its token belongs
// to (migration 0023). Every write goes through the app's own routes, so it meets the same checks and records the
// same activity as a person in the app; names and keys are looked up in mcp-lookup.ts. Stateless: each request gets its own server and transport.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { fromBase64 } from './bytes'
import { documentColors } from './document-input'
import { type QuestionOption, labelColors, priorities, statuses } from './issue-input'
import { issueUrl, publicOrigin } from './links'
import { type Brief, type Names, briefsOf, familyOf, issueNumbers, listIssues, readNames } from './mcp-lookup'
import { relationTypes } from './relations'
import { keyOf as issueKeySql, now } from './sql'
import { fold } from './text'
import { checkUpload } from './uploads'

type Issue = {
  number: number
  key: string
  title: string
  description: string
  status: string
  priority: string
  assigneeId: string | null
  parentNumber: number | null
  dueDate: string | null
  projectId: number
  labels: string[]
  documents: number[]
  relations: { type: string; number: number }[]
}
type Event = {
  id: number
  kind: string
  userId: string | null
  body?: string
  from: unknown
  to: unknown
  createdAt: string
  parentId?: number | null
  reactions?: { emoji: string; userId: string }[]
}
type Document = { id: number; title: string; content: string; icon: string | null; color: string | null; updatedAt: string }
type Project = { key: string; name: string; archived: boolean }
type PullRequest = {
  number: number
  title: string
  url: string
  state: string
  draft: boolean
  review: string | null
  checks: string | null
  author: string | null
  authorId: string | null
}
type Commit = { sha: string; message: string }
type Question = {
  id: number
  key: string
  title: string
  body: string
  createdAt: string
  askedBy: string
  askedOf: string
  options: QuestionOption[]
  blocking: boolean
  answer: { option: number | null; label: string | null; body: string; at: string; relayedBy: string | null } | null
  withdrawnAt: string | null
  withdrawnBy: string | null
}

// A mistake the agent can fix, answered as a tool error rather than a server failure.
class ToolError extends Error {}
const fail = (message: string): never => {
  throw new ToolError(message)
}

// Text with "\n" typed as two characters and no real line break: an escaping slip that would be stored as is.
const escapedNewlines = (value: unknown): boolean =>
  typeof value === 'string'
    ? value.includes('\\n') && !value.includes('\n')
    : typeof value === 'object' && value !== null && Object.values(value).some(escapedNewlines)

// Well below an upload's 10 MB: a picture shows at avatar size, and the base64 travels inside the JSON-RPC body.
const MAX_PICTURE_BYTES = 1024 * 1024

// One result past this is cut, so a single call can't flood the agent's context (about 20k tokens).
const MAX_RESULT_CHARS = 80_000
// One Inbox item's text past this is cut: get_issue has the whole comment.
const MAX_INBOX_BODY = 500
// get_issue shows the newest events of a long issue.
const MAX_ACTIVITY = 50

// wait answers within this, under the 60 s an MCP client's request times out by default; it polls the Inbox meanwhile.
const MAX_WAIT_SECONDS = 50
const WAIT_POLL_MS = 2000

// Tool sets an agent picks with ?toolsets= on the server's URL; without it, the default ones.
const toolsets = ['issues', 'documents', 'github', 'admin'] as const
type Toolset = (typeof toolsets)[number]
const defaultToolsets: Toolset[] = ['issues', 'documents', 'github']
// read: changes nothing. write: undone by another call. destructive: deletes, or overwrites text that keeps no history.
type Effect = 'read' | 'write' | 'destructive'

// An empty list or null says nothing an absent field doesn't.
const some = <T>(list: T[]) => (list.length ? list : undefined)

export async function handleMcp(
  request: Request,
  me: { id: string; name: string },
  db: D1Database,
  route: (request: Request) => Promise<Response>,
  hasGitHub: () => Promise<boolean>,
) {
  const params = new URL(request.url).searchParams
  const readOnlyParam = params.get('read_only')?.trim().toLowerCase()
  // Anything unclear is refused: taking it for false would hand out the tools that write.
  if (readOnlyParam !== undefined && !['true', '1', '', 'false', '0'].includes(readOnlyParam))
    return Response.json({ error: 'read_only must be true or false' }, { status: 400 })
  const readOnly = readOnlyParam !== undefined && !['false', '0'].includes(readOnlyParam)
  const asked = params
    .get('toolsets')
    ?.split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean)
  const unknown = asked?.filter((name) => name !== 'all' && !toolsets.includes(name as Toolset))
  if (unknown?.length) return Response.json({ error: `No toolset ${unknown.join(', ')}. Toolsets: ${toolsets.join(', ')}, all` }, { status: 400 })
  const enabled = new Set<Toolset>(!asked ? defaultToolsets : asked.includes('all') ? toolsets : (asked as Toolset[]))
  // The projects this connection works in (TCK-318), like ?project=WEB,API: a default for calls that name none, not a limit.
  const projectKeys = (params.get('project') ?? '').split(',').filter((key) => key.trim())
  const messages = [
    await request
      .clone()
      .json()
      .catch(() => null),
  ].flat() as ({ method?: string; params?: { name?: string } } | null)[]
  const starts = messages.some((message) => message?.method === 'initialize')
  // The pull request tool shows once GitHub has sent Tack one: asked only when the answer turns on it.
  const asksGitHub = starts || messages.some((message) => message?.method === 'tools/list' || message?.params?.name === 'list_pull_requests')
  if (enabled.has('github') && asksGitHub && !(await hasGitHub())) enabled.delete('github')

  const api = async <T>(method: string, path: string, body?: unknown, type = 'application/json'): Promise<T> => {
    const init = { method, headers: { 'content-type': type }, body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body) }
    const response = await route(new Request(new URL(path, request.url), init))
    const text = await response.text()
    const data = text ? (JSON.parse(text) as unknown) : null
    if (!response.ok) fail((data as { error?: string } | null)?.error ?? `${method} ${path} answered ${response.status}`)
    return data as T
  }

  // When the agent was last heard from (TCK-147, migration 0040): its last call, and its last that named an issue
  // assigned to it, by a current or former key. Each is written at most once a minute.
  const stale = (column: string) => `(${column} IS NULL OR ${column} < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 minute'))`
  const heard = (key: unknown) =>
    db.batch([
      db.prepare(`UPDATE users SET last_call_at = ${now} WHERE id = ? AND is_agent = 1 AND ${stale('last_call_at')}`).bind(me.id),
      ...(typeof key === 'string'
        ? [
            db
              .prepare(
                `UPDATE issues SET agent_call_at = ${now} WHERE assignee_id = ?1 AND ${stale('agent_call_at')}
                 AND (${issueKeySql('issues')} = ?2 OR number IN (SELECT issue_number FROM issue_former_keys WHERE key = ?2))`,
              )
              .bind(me.id, key.trim().toUpperCase()),
          ]
        : []),
    ])

  const names = () => readNames(db)
  const numbersIn = async (keys: string[]) => {
    const found = await issueNumbers(db, keys)
    return keys.map((key) => found.get(key) ?? fail(`No issue ${key}`))
  }
  const numberIn = async (key: string) => (await numbersIn([key]))[0]!
  const projectIn = (ws: Names, key: string) => {
    const wanted = key.trim().toUpperCase()
    return (
      ws.projects.find((project) => project.key === wanted || project.formerKeys.includes(wanted)) ??
      fail(`No project ${key}. Projects: ${ws.projects.map((project) => project.key).join(', ')}`)
    )
  }
  // Undefined without any; a project given twice, or by a former key too, counts once.
  const defaultProjects = (ws: Names) => (projectKeys.length ? [...new Set(projectKeys.map((key) => projectIn(ws, key)))] : undefined)
  // Where an issue goes when nobody says: the one open project it can only be, never a guess.
  const projectForNew = (ws: Names) => {
    const open = (defaultProjects(ws) ?? ws.projects).filter((project) => !project.archived)
    if (open.length === 1) return open[0]!.id
    const choices = (open.length ? open : ws.projects.filter((project) => !project.archived)).map(({ key, name }) => `${key} (${name})`)
    return fail(`Which project? Give project, one of: ${choices.join(', ')}`)
  }
  // "me", "nobody", a full name or the start of one (a first name), in any case.
  const personIn = (ws: Names, who: string | null) => {
    const wanted = who?.trim().toLowerCase()
    if (!wanted || wanted === 'nobody') return null
    if (wanted === 'me') return me.id
    const exact = ws.users.filter((user) => user.name.toLowerCase() === wanted)
    const found = exact.length ? exact : ws.users.filter((user) => user.name.toLowerCase().startsWith(wanted))
    if (found.length !== 1)
      fail(`${found.length ? 'More than one person' : 'Nobody'} matches ${who}. People: ${ws.users.map((user) => user.name).join(', ')}`)
    return found[0]!.id
  }
  const labelsIn = (ws: Names, names: string[]) =>
    names.map(
      (name) =>
        ws.labels.find((label) => fold(label.name) === fold(name.trim()))?.name ??
        fail(`No label ${name}. Labels: ${ws.labels.map((label) => label.name).join(', ')}`),
    )

  const nameOf = (ws: Names, id: string | null) => (id ? (ws.users.find((user) => user.id === id)?.name ?? id) : undefined)
  const reactionsBy = (ws: Names, reactions: Event['reactions']) =>
    reactions?.length ? reactions.map(({ emoji, userId }) => ({ emoji, by: nameOf(ws, userId) })) : undefined
  // A question as an agent reads it: names for ids, and its state as answer or withdrawn.
  const questionFor = (ws: Names, question: Question) => ({
    id: question.id,
    issue: question.key,
    question: question.body,
    askedBy: nameOf(ws, question.askedBy),
    askedOf: nameOf(ws, question.askedOf),
    options: question.options,
    blocking: question.blocking,
    answer: question.answer
      ? {
          option: question.answer.option,
          label: question.answer.label,
          body: question.answer.body,
          at: question.answer.at,
          relayedBy: nameOf(ws, question.answer.relayedBy),
        }
      : null,
    withdrawn: question.withdrawnAt ? { by: nameOf(ws, question.withdrawnBy), at: question.withdrawnAt } : undefined,
  })
  // The keys of the issues that parent and relation events name by number.
  const keysIn = async (events: Event[]) => {
    const numbers = events.flatMap(({ kind, from, to }) =>
      kind === 'parent' ? [from, to] : kind === 'relation' ? [from, to].map((value) => (value as { number: number } | null)?.number) : [],
    )
    const known = numbers.filter((number) => typeof number === 'number')
    return new Map(known.length ? (await briefsOf(db, [...new Set(known)])).map(({ number, key }) => [number, key]) : [])
  }
  // An activity event's old or new value, with names and keys for ids.
  const valueFor = (ws: Names, keys: Map<number, string>, kind: string, value: unknown) => {
    if (value === null || value === undefined) return undefined
    if (kind === 'assignee') return nameOf(ws, value as string)
    if (kind === 'parent') return keys.get(value as number)
    if (kind === 'project') return ws.projects.find((project) => project.id === value)?.key ?? 'a deleted project'
    if (kind !== 'relation') return value
    const { type, number } = value as { type: string; number: number }
    return { type, key: keys.get(number) }
  }
  // An activity event as an agent reads it: a comment with its id, reply and reactions, or a change.
  const eventFor = (ws: Names, keys: Map<number, string>, { id, kind, userId, body, from, to, createdAt, parentId, reactions }: Event) =>
    kind === 'comment'
      ? { id, kind, by: nameOf(ws, userId), at: createdAt, replyTo: parentId ?? undefined, body, reactions: reactionsBy(ws, reactions) }
      : { kind, by: nameOf(ws, userId), at: createdAt, from: valueFor(ws, keys, kind, from), to: valueFor(ws, keys, kind, to) }
  // An issue in a list or as a write answers it. No priority is left out like any other field that says nothing.
  const summary = (
    ws: Names,
    issue: Pick<Issue, 'key' | 'title' | 'status' | 'priority' | 'assigneeId' | 'labels' | 'dueDate'>,
    parent?: string | null,
  ) => ({
    key: issue.key,
    title: issue.title,
    status: issue.status,
    priority: issue.priority === 'none' ? undefined : issue.priority,
    assignee: nameOf(ws, issue.assigneeId),
    labels: some(issue.labels),
    dueDate: issue.dueDate ?? undefined,
    parent: parent ?? undefined,
  })
  const saved = async (ws: Names, issue: Issue) =>
    summary(ws, issue, issue.parentNumber === null ? null : (await briefsOf(db, [issue.parentNumber]))[0]?.key)
  // A pull request as an agent reads it: what decides its next step. The url names the repository.
  const pullRequestFor = ({ number, title, url, state, draft, review, checks }: PullRequest) => ({
    number,
    title,
    url,
    state,
    draft: draft || undefined,
    review: review ?? undefined,
    checks: checks ?? undefined,
  })

  // The tools this caller gets: their toolset is enabled and, with read_only, they change nothing. Registered on the
  // server below, once the instructions can name exactly these.
  const shown: { name: string; register: (server: McpServer) => void }[] = []
  const tool = <Shape extends z.ZodRawShape>(
    set: Toolset,
    effect: Effect,
    name: string,
    description: string,
    shape: Shape,
    run: (args: z.infer<z.ZodObject<Shape>>) => Promise<unknown>,
  ) => {
    if (!enabled.has(set) || (readOnly && effect !== 'read')) return
    const annotations = { readOnlyHint: effect === 'read', destructiveHint: effect === 'destructive', openWorldHint: false }
    // Strict: an unknown argument fails the SDK's validation, before run reaches any route.
    const inputSchema = z.strictObject(shape)
    shown.push({
      name,
      register: (server) =>
        server.registerTool(name, { description, inputSchema, annotations }, (async (args: z.infer<z.ZodObject<Shape>>) => {
          try {
            if (escapedNewlines(args)) fail('A text holds "\\n" typed as two characters and no line breaks: send real line breaks instead.')
            // Side by side; both settle before the answer, so the stamp is written even when the tool fails.
            const [stamped, ran] = await Promise.allSettled([heard((args as { key?: unknown }).key), run(args)])
            if (ran.status === 'rejected') throw ran.reason
            if (stamped.status === 'rejected') throw stamped.reason
            const text = JSON.stringify(ran.value) ?? 'null'
            return {
              content: [
                {
                  type: 'text' as const,
                  text:
                    text.length > MAX_RESULT_CHARS
                      ? `${text.slice(0, MAX_RESULT_CHARS)}\n[Cut at ${MAX_RESULT_CHARS} of ${text.length} characters: ask for less.]`
                      : text,
                },
              ],
            }
          } catch (cause) {
            if (cause instanceof ToolError) return { content: [{ type: 'text' as const, text: cause.message }], isError: true }
            throw cause
          }
        }) as never),
    })
  }

  const key = z.string().describe('An issue key, like TCK-12')
  const who = z.string().nullable().describe('"me", a person\'s name (a first name will do), or null for nobody')
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A day like 2026-12-31')
  const edit = z
    .strictObject({
      old: z.string().optional().describe('Text that occurs exactly once; leave it out to add new as a paragraph at the end'),
      new: z.string(),
    })
    .optional()

  tool(
    'issues',
    'read',
    'list_issues',
    'Issues, most recently updated first. Done and canceled ones only with includeClosed or a status filter.',
    {
      project: z.string().optional().describe('A project key, or "*" for every project; without it, the ones this connection works in'),
      status: z.array(z.enum(statuses)).optional(),
      assignee: z.string().optional().describe('"me", "nobody" or a person\'s name'),
      label: z.string().optional(),
      query: z.string().optional().describe('Words that must all appear in the title or description'),
      includeClosed: z.boolean().optional(),
      dueBefore: day.optional().describe("Only issues due before this day; today's date gives the overdue ones"),
      parent: z.string().optional().describe('An issue key: only its sub-issues'),
      limit: z.number().int().min(1).max(200).default(50),
    },
    async ({ project, status, assignee, label, query, includeClosed, dueBefore, parent, limit }) => {
      const [ws, parentNumber] = await Promise.all([names(), parent === undefined ? undefined : numberIn(parent)])
      const inProjects = () => {
        if (project?.trim() === '*') return undefined
        if (project !== undefined) return [projectIn(ws, project)]
        // A parent names its sub-issues itself, whichever project they're in.
        return parent === undefined ? defaultProjects(ws) : undefined
      }
      const found = await listIssues(db, {
        projectIds: inProjects()?.map(({ id }) => id),
        parentNumber,
        assigneeId: assignee === undefined ? undefined : personIn(ws, assignee),
        label: label === undefined ? undefined : labelsIn(ws, [label])[0],
        dueBefore,
        status,
        includeClosed,
        words: query?.toLowerCase().split(/\s+/).filter(Boolean) ?? [],
      })
      return { total: found.length, issues: found.slice(0, limit).map((issue) => summary(ws, issue, issue.parent)) }
    },
  )

  tool(
    'issues',
    'read',
    'get_issue',
    `One issue: description, sub-issues, relations, linked document ids, pull requests, commits, questions and its newest ${MAX_ACTIVITY} comments.`,
    {
      key,
      activity: z.boolean().optional().describe('false leaves out the comments, when you only need its state'),
      changes: z.boolean().optional().describe('true adds who changed which field when, and pull request events, among the comments'),
    },
    async ({ key, activity = true, changes = false }) => {
      const number = await numberIn(key)
      const [ws, issue, family, events, pullRequests, commits, questions] = await Promise.all([
        names(),
        api<Issue>('GET', `/api/issues/${number}`),
        familyOf(db, number),
        activity || changes ? api<Event[]>('GET', `/api/issues/${number}/activity`) : undefined,
        api<(PullRequest & { fixes: boolean; checkList: { name: string; state: string; url: string }[] })[]>(
          'GET',
          `/api/issues/${number}/pull-requests`,
        ),
        api<Commit[]>('GET', `/api/issues/${number}/commits`),
        api<Question[]>('GET', `/api/questions?all&issue=${number}`),
      ])
      const brief = ({ key, title, status }: Brief) => ({ key, title, status })
      const relative = (number: number | null) => family.find((other) => other.number === number)
      const wanted = events?.filter((event) => (event.kind === 'comment' ? activity : changes))
      const shownEvents = wanted?.slice(-MAX_ACTIVITY)
      const keys = await keysIn(shownEvents ?? [])
      return {
        ...summary(ws, issue, relative(issue.parentNumber)?.key),
        project: ws.projects.find((project) => project.id === issue.projectId)?.key,
        description: issue.description,
        subIssues: some(family.filter((other) => other.parentNumber === number).map(brief)),
        relations: some(
          issue.relations.flatMap(({ type, number }) => {
            const other = relative(number)
            return other ? [{ type, ...brief(other) }] : []
          }),
        ),
        documents: some(issue.documents),
        pullRequests: some(
          pullRequests.map((pr) => ({
            ...pullRequestFor(pr),
            fixes: pr.fixes || undefined,
            failing: some(pr.checkList.filter((check) => check.state === 'failing').map(({ name, url }) => ({ name, url }))),
          })),
        ),
        // As git log --oneline shows them.
        commits: some(commits.map(({ sha, message }) => `${sha.slice(0, 7)} ${message.split('\n')[0]}`)),
        questions: some(questions.map((question) => questionFor(ws, question))),
        olderActivity: wanted && wanted.length > MAX_ACTIVITY ? wanted.length - MAX_ACTIVITY : undefined,
        activity: shownEvents?.map((event) => eventFor(ws, keys, event)),
      }
    },
  )

  const fields = {
    title: z.string().optional(),
    description: z.string().optional().describe('Markdown'),
    status: z.enum(statuses).optional(),
    priority: z.enum(priorities).optional(),
    assignee: who.optional(),
    labels: z.array(z.string()).optional().describe('Existing label names; on an update, the whole new set'),
    documents: z.array(z.number().int()).optional().describe('Ids of documents to link; on an update, the whole new set'),
    dueDate: z.string().nullable().optional().describe('YYYY-MM-DD, or null for none'),
    parent: z.string().nullable().optional().describe('The key of the issue this is a sub-issue of, or null for none'),
    project: z.string().optional().describe('A project key'),
  }
  // The route's body for the fields given: names become ids, keys numbers.
  const bodyFor = async (ws: Names, args: { [field in keyof typeof fields]?: z.infer<(typeof fields)[field]> }) => {
    const { assignee, labels, parent, project, ...rest } = args
    return {
      ...rest,
      ...(assignee !== undefined && { assigneeId: personIn(ws, assignee) }),
      ...(labels !== undefined && { labels: labelsIn(ws, labels) }),
      ...(parent !== undefined && { parentNumber: parent === null ? null : await numberIn(parent) }),
      ...(project !== undefined && { projectId: projectIn(ws, project).id }),
    }
  }

  tool(
    'issues',
    'write',
    'create_issue',
    "Creates an issue. Without a project it goes in this connection's, or the only open one; with several to pick from it fails and names them. Status defaults to todo, priority to none.",
    { ...fields, title: z.string() },
    async (args) => {
      const ws = await names()
      const projectId = args.project === undefined ? projectForNew(ws) : undefined
      return saved(ws, await api<Issue>('POST', '/api/issues', { status: 'todo', priority: 'none', projectId, ...(await bodyFor(ws, args)) }))
    },
  )

  tool(
    'issues',
    'destructive',
    'update_issue',
    'Changes the fields given and leaves the rest. A new title or description replaces the old one for good; edit changes one passage.',
    {
      key,
      ...fields,
      edit: edit.describe('Changes one passage of the description instead of replacing it'),
      addLabels: z.array(z.string()).optional().describe('Label names to add, keeping the others'),
      removeLabels: z.array(z.string()).optional().describe('Label names to take off, keeping the others'),
    },
    async ({ key, edit, addLabels, removeLabels, ...args }) => {
      const [ws, number] = await Promise.all([names(), numberIn(key)])
      // The route applies edit, addLabels and removeLabels to what's saved, so a change landing meanwhile is kept.
      const updated = await api<Issue>('PATCH', `/api/issues/${number}`, {
        ...(await bodyFor(ws, args)),
        edit,
        addLabels: addLabels && labelsIn(ws, addLabels),
        removeLabels: removeLabels && labelsIn(ws, removeLabels),
      })
      return saved(ws, updated)
    },
  )

  tool(
    'issues',
    'write',
    'comment',
    'Adds a Markdown comment to an issue, or a reply to one of its comments.',
    { key, body: z.string(), replyTo: z.number().int().optional().describe('The id of a comment, from get_issue') },
    async ({ key, body, replyTo }) => {
      const created = await api<Event>('POST', `/api/issues/${await numberIn(key)}/comments`, { body, parentId: replyTo })
      return { id: created.id }
    },
  )

  tool(
    'issues',
    'write',
    'ask',
    'Asks one person a question on an issue, as a comment that mentions them. They answer from their Inbox in one click or their own words; read the answer with questions or get_issue.',
    {
      key,
      question: z.string().describe('Markdown: what to decide, with what they need to decide it'),
      options: z
        .array(z.strictObject({ label: z.string().describe('Up to 80 characters'), reason: z.string().describe('One line, up to 200 characters') }))
        .min(2)
        .max(4)
        .describe('2 to 4, your pick first'),
      askedOf: z.string().describe("A person's name (a first name will do); not an agent"),
      blocking: z.boolean().optional().describe('Whether the issue waits on the answer; true by default'),
    },
    async ({ key, question, options, askedOf, blocking }) => {
      const [ws, number] = await Promise.all([names(), numberIn(key)])
      const asked = await api<Question>('POST', `/api/issues/${number}/questions`, {
        body: question,
        options,
        askedOf: personIn(ws, askedOf) ?? fail(`askedOf must name a person. People: ${ws.users.map((user) => user.name).join(', ')}`),
        blocking,
      })
      return { id: asked.id, url: issueUrl(publicOrigin(request), asked.key, asked.id) }
    },
  )

  tool(
    'issues',
    'write',
    'record_answer',
    'Records the answer a person gave you in your chat to an open question you asked with ask: the option they picked, or their own words. It closes the question as their answer in Tack would and shows as relayed by you.',
    {
      key,
      question: z.number().int().describe('The question id ask answered'),
      option: z.string().optional().describe('The label of the option they picked'),
      words: z.string().optional().describe('Their answer in their own words, instead of an option'),
    },
    async ({ key, question, option, words }) => {
      if ((option === undefined) === (words === undefined)) fail('Give exactly one of option or words')
      const [ws, number] = await Promise.all([names(), numberIn(key)])
      const asked =
        (await api<Question[]>('GET', `/api/questions?all&issue=${number}`)).find((found) => found.id === question) ??
        fail(`No question ${question} on ${key}`)
      const index = asked.options.findIndex((found) => found.label.toLowerCase() === option?.trim().toLowerCase())
      if (option !== undefined && index < 0) fail(`No option ${option}. Options: ${asked.options.map((found) => found.label).join(', ')}`)
      const answered = await api<Question>(
        'POST',
        `/api/issues/${number}/questions/${question}/relay`,
        option === undefined ? { body: words } : { option: index },
      )
      return questionFor(ws, answered)
    },
  )

  tool(
    'issues',
    'read',
    'questions',
    'Questions, newest first: open ones unless includeClosed, on one issue, asked of you or asked by you, each with its answer once given.',
    {
      key: z.string().optional().describe('An issue key: only its questions'),
      askedOfMe: z.boolean().optional(),
      askedByMe: z.boolean().optional(),
      includeClosed: z.boolean().optional().describe('Answered and withdrawn ones too'),
    },
    async ({ key, askedOfMe, askedByMe, includeClosed }) => {
      const [ws, number] = await Promise.all([names(), key === undefined ? undefined : numberIn(key)])
      const params = new URLSearchParams()
      if (includeClosed) params.set('all', '')
      if (number !== undefined) params.set('issue', String(number))
      if (askedOfMe) params.set('askedOf', 'me')
      if (askedByMe) params.set('askedBy', 'me')
      return (await api<Question[]>('GET', `/api/questions?${params}`)).map((question) => questionFor(ws, question))
    },
  )

  const commentId = z.number().int().describe('The id of a comment, from get_issue')
  tool(
    'issues',
    'destructive',
    'edit_comment',
    'Replaces the text of one of your own comments; the old text is gone.',
    { key, id: commentId, body: z.string() },
    async ({ key, id, body }) => {
      await api('PATCH', `/api/issues/${await numberIn(key)}/comments/${id}`, { body })
      return { ok: true }
    },
  )

  tool(
    'issues',
    'destructive',
    'delete_comment',
    'Deletes one of your own comments, and its replies with it.',
    { key, id: commentId },
    async ({ key, id }) => {
      await api('DELETE', `/api/issues/${await numberIn(key)}/comments/${id}`)
      return { ok: true }
    },
  )

  tool(
    'issues',
    'write',
    'react',
    "Adds your emoji reaction to anyone's comment, or takes it back if it's already there. Answers the comment's reactions.",
    { key, id: commentId, emoji: z.string().describe('One emoji') },
    async ({ key, id, emoji }) => {
      const [ws, number] = await Promise.all([names(), numberIn(key)])
      const reactions = await api<Event['reactions']>('POST', `/api/issues/${number}/comments/${id}/reactions`, { emoji })
      return reactionsBy(ws, reactions) ?? []
    },
  )

  tool(
    'issues',
    'write',
    'relate',
    'Sets how two issues relate, read from the first ("TCK-1 blocked-by TCK-2"), or removes their relation with type none.',
    { key, type: z.enum([...relationTypes, 'none']), other: key },
    async ({ key, type, other }) => {
      const [number, related] = await numbersIn([key, other])
      const path = `/api/issues/${number}/relations/${related}`
      await (type === 'none' ? api('DELETE', path) : api('PUT', path, { type }))
      return { ok: true }
    },
  )

  tool(
    'issues',
    'read',
    'inbox',
    'What you were told about: mentions, replies, and changes to issues assigned to you, newest 50, by issue. Unread only unless all is true. mark_inbox marks them read.',
    { all: z.boolean().optional() },
    async ({ all }) => {
      const today = new Date().toISOString().slice(0, 10)
      type Item = {
        reason: string
        readAt: string | null
        archivedAt: string | null
        issue: { number: number; key: string; title: string; status: string }
        event: Event
      }
      const [found, ws] = await Promise.all([api<Item[]>('GET', `/api/inbox?today=${today}`), names()])
      const items = found.filter((item) => all || !item.readAt).slice(0, 50)
      const clip = (body: string) => (body.length > MAX_INBOX_BODY ? `${body.slice(0, MAX_INBOX_BODY)}… [cut: get_issue has the rest]` : body)
      return [...new Set(items.map(({ issue }) => issue.key))].map((key) => {
        const mine = items.filter(({ issue }) => issue.key === key)
        const { title, status } = mine[0]!.issue
        return {
          key,
          title,
          status,
          events: mine.map(({ reason, readAt, archivedAt, event }) => ({
            reason,
            read: all ? !!readAt : undefined,
            archived: archivedAt ? true : undefined,
            what: event.kind,
            by: nameOf(ws, event.userId),
            at: event.createdAt,
            body: event.body ? clip(event.body) : undefined,
          })),
        }
      })
    },
  )

  tool(
    'issues',
    'write',
    'mark_inbox',
    'Marks what you were told about these issues read or unread, or archives it (which marks it read) or brings it back.',
    { keys: z.array(key).min(1), read: z.boolean().optional(), archived: z.boolean().optional() },
    async ({ keys, read, archived }) => {
      if (read === undefined && archived === undefined) fail('Give read, archived or both')
      const numbers = [...new Set(await numbersIn(keys))]
      if (archived !== undefined) await Promise.all(numbers.map((number) => api(archived ? 'PUT' : 'DELETE', `/api/inbox/archived/${number}`)))
      if (read !== undefined) await api('PATCH', '/api/inbox', { issues: numbers, read })
      return { ok: true }
    },
  )

  tool(
    'issues',
    'read',
    'wait',
    'Waits up to seconds for anything new for you: your Inbox, your question withdrawn or relayed; with key, that issue only. Answers what happened or timedOut, with a cursor for the next one. Without one, it starts after your last change: ask, then wait.',
    {
      key: z.string().optional().describe('An issue key: only what happens on it'),
      cursor: z.string().optional().describe('The cursor the last wait answered'),
      seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).default(MAX_WAIT_SECONDS).describe('How long to wait; 0 only looks'),
    },
    async ({ key, cursor, seconds }) => {
      type Item = { reason: string; issue: { number: number; key: string; title: string; status: string }; event: Event }
      type New = { items: Item[]; closed: Question[]; cursor: string }
      const issue = key === undefined ? undefined : await numberIn(key)
      const deadline = Date.now() + seconds * 1000
      for (let after = cursor; ;) {
        const params = new URLSearchParams()
        if (after !== undefined) params.set('after', after)
        if (issue !== undefined) params.set('issue', String(issue))
        const found = await api<New>('GET', `/api/inbox/new?${params}`)
        if (found.items.length || found.closed.length) {
          const [ws, keys] = await Promise.all([names(), keysIn(found.items.map((item) => item.event))])
          return {
            happened: [
              ...found.items.map(({ reason, issue, event }) => ({ key: issue.key, title: issue.title, reason, ...eventFor(ws, keys, event) })),
              ...found.closed.map((question) =>
                question.withdrawnAt
                  ? {
                      key: question.key,
                      title: question.title,
                      reason: 'withdrawn',
                      question: question.id,
                      by: nameOf(ws, question.withdrawnBy),
                      at: question.withdrawnAt,
                    }
                  : { key: question.key, title: question.title, reason: 'answered', question: question.id, answer: questionFor(ws, question).answer },
              ),
            ],
            cursor: found.cursor,
          }
        }
        after = found.cursor
        const left = deadline - Date.now()
        if (left <= 0) return { timedOut: true, cursor: after }
        await new Promise((resolve) => setTimeout(resolve, Math.min(WAIT_POLL_MS, left)))
      }
    },
  )

  tool('documents', 'read', 'list_documents', 'Documents (Markdown pages) by id and title, most recently updated first.', {}, async () =>
    (await api<Document[]>('GET', '/api/documents')).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
  )

  tool(
    'documents',
    'read',
    'get_document',
    'One document with its Markdown content. A long one comes in parts: call again with offset set to nextOffset, until there is none.',
    { id: z.number().int(), offset: z.number().int().min(0).default(0).describe('The character to read from') },
    async ({ id, offset }) => {
      const { title, content, icon, color, updatedAt } = await api<Document>('GET', `/api/documents/${id}`)
      const part = (end: number) => ({
        id,
        title,
        content: content.slice(offset, end),
        nextOffset: end < content.length ? end : undefined,
        icon: icon ?? undefined,
        color: color ?? undefined,
        updatedAt,
      })
      const fits = (end: number) => JSON.stringify(part(end)).length <= MAX_RESULT_CHARS
      if (fits(content.length)) return part(content.length)
      // The furthest end that fits, since quotes and line breaks take more room as JSON; never inside a character's pair.
      let [low, high] = [offset, content.length]
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2)
        if (fits(middle)) low = middle
        else high = middle
      }
      return part(/[\uD800-\uDBFF]/.test(content[low - 1]!) ? low - 1 : low)
    },
  )

  const looks = {
    icon: z.string().nullable().optional().describe('An icon name, like book, flag, rocket-launch or code-bracket; null for the plain page'),
    color: z.enum(documentColors).nullable().optional().describe("The icon's color; null for gray"),
  }
  tool(
    'documents',
    'write',
    'create_document',
    'Creates a document.',
    { title: z.string().optional(), content: z.string().optional().describe('Markdown'), ...looks },
    async (fields) => {
      const saved = await api<Document>('POST', '/api/documents', fields)
      return { id: saved.id, title: saved.title }
    },
  )

  tool(
    'documents',
    'destructive',
    'update_document',
    'Changes the fields given. content replaces the whole text for good, so prefer edit, which changes one passage.',
    {
      id: z.number().int(),
      title: z.string().optional(),
      content: z.string().optional().describe('Markdown'),
      edit: edit.describe('Changes one passage of the content instead of replacing it'),
      ...looks,
    },
    async ({ id, ...body }) => {
      // The route applies edit to what's saved, so a save landing meanwhile is kept.
      const saved = await api<Document>('PATCH', `/api/documents/${id}`, body)
      return { id: saved.id, title: saved.title }
    },
  )

  tool(
    'documents',
    'destructive',
    'delete_document',
    'Deletes a document and unlinks it from its issues.',
    { id: z.number().int() },
    async ({ id }) => {
      await api('DELETE', `/api/documents/${id}`)
      return { ok: true }
    },
  )

  tool(
    'github',
    'read',
    'list_pull_requests',
    'Open pull requests from every linked GitHub repository, or those in another state, most recently changed first, with the issues each mentions.',
    {
      mine: z.boolean().optional().describe('Only the ones you wrote, through the GitHub account linked to you in Tack'),
      state: z.enum(['open', 'closed', 'merged', 'all']).default('open'),
      limit: z.number().int().min(1).max(300).default(50),
    },
    async ({ mine, state, limit }) => {
      const pullRequests = await api<(PullRequest & { issues: number[]; updatedAt: string })[]>('GET', '/api/pull-requests')
      const found = pullRequests.filter((pr) => (!mine || pr.authorId === me.id) && (state === 'all' || pr.state === state))
      const listed = found.slice(0, limit)
      const keys = new Map((await briefsOf(db, [...new Set(listed.flatMap((pr) => pr.issues))])).map(({ number, key }) => [number, key]))
      return {
        total: found.length,
        pullRequests: listed.map((pr) => ({
          ...pullRequestFor(pr),
          author: pr.author ?? undefined,
          updatedAt: pr.updatedAt,
          issues: some(pr.issues.map((number) => keys.get(number))),
        })),
      }
    },
  )

  const labelColor = z.enum(labelColors).optional()
  tool(
    'admin',
    'write',
    'create_label',
    'Creates a label. Without a color it takes the one fewest labels use.',
    { name: z.string(), color: labelColor },
    async (label) => api('POST', '/api/labels', label),
  )

  // A label's route names it in the case it was created with.
  const labelPath = async (name: string) => `/api/labels/${encodeURIComponent(labelsIn(await names(), [name])[0]!)}`
  tool(
    'admin',
    'write',
    'update_label',
    'Renames a label (its issues keep it) or changes its color.',
    { name: z.string().describe('The label as it is called now'), newName: z.string().optional(), color: labelColor },
    async ({ name, newName, color }) => api('PATCH', await labelPath(name), { name: newName, color }),
  )

  tool('admin', 'destructive', 'delete_label', 'Deletes a label and takes it off every issue.', { name: z.string() }, async ({ name }) => {
    await api('DELETE', await labelPath(name))
    return { ok: true }
  })

  tool(
    'admin',
    'write',
    'create_project',
    'Creates a project. Its key, 2 to 5 letters or digits, starts the key of every issue in it.',
    { name: z.string(), key: z.string() },
    async (project) => {
      const { key, name } = await api<Project>('POST', '/api/projects', project)
      return { key, name }
    },
  )

  tool(
    'admin',
    'write',
    'update_project',
    'Renames a project, or archives it (its issues stay, new ones go elsewhere) or brings it back.',
    { key: z.string().describe('A project key'), name: z.string().optional(), archived: z.boolean().optional() },
    async ({ key, ...change }) => {
      const saved = await api<Project>('PATCH', `/api/projects/${projectIn(await names(), key).id}`, change)
      return { key: saved.key, name: saved.name, archived: saved.archived }
    },
  )

  // Only ever the caller's own account, through the routes a person uses for theirs.
  const imageTypes = ['png', 'jpeg', 'webp', 'gif'] as const
  tool(
    'admin',
    'write',
    'set_my_picture',
    'Sets your own profile picture from an image as base64, up to 1 MB; a square image around 256 px is enough. data null removes it.',
    {
      data: z.string().max(1_400_000).nullable().describe('The image file as base64, or null to go back to the gradient made from your name'),
      type: z.enum(imageTypes).optional().describe('The image type; needed with data'),
    },
    async ({ data, type }) => {
      if (data === null) return { picture: (await api<{ avatarUrl: string | null }>('PATCH', '/api/account', { avatarUrl: null })).avatarUrl }
      if (!type) fail('type is needed with data')
      let bytes = new Uint8Array()
      try {
        bytes = fromBase64(data)
      } catch {
        fail('data must be base64')
      }
      if (bytes.length > MAX_PICTURE_BYTES) fail('A picture can be up to 1 MB; a square image around 256 px is enough')
      const checked = checkUpload(bytes)
      if (checked.ok && checked.type !== `image/${type}`) fail(`That image is ${checked.type}, not image/${type}`)
      return { picture: (await api<{ avatarUrl: string }>('POST', '/api/account/avatar', bytes, `image/${type}`)).avatarUrl }
    },
  )

  // Instructions only go out on initialize, so only then are the names read for them.
  let instructions: string | undefined
  if (starts) {
    const ws = await names()
    try {
      const works = defaultProjects(ws)?.map((project) => project.key)
      instructions = instructionsFor(ws, me.name, new Set(shown.map((tool) => tool.name)), enabled, works)
    } catch (cause) {
      // A project in the address that doesn't exist.
      if (cause instanceof ToolError) return Response.json({ error: cause.message }, { status: 400 })
      throw cause
    }
  }
  const server = new McpServer({ name: 'tack', version: '1.0.0' }, { instructions })
  for (const { register } of shown) register(server)
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}

// The server's instructions for these tools only: a line whose tools are hidden is left out, so it never names one.
function instructionsFor(ws: Names, you: string, names: Set<string>, enabled: Set<Toolset>, works: string[] | undefined) {
  const has = (...tools: string[]) => tools.every((name) => names.has(name))
  const editable = ['update_issue', 'update_document'].filter((name) => names.has(name))
  const steps = [
    has('list_issues', 'create_issue') && "Before filing, list_issues with a query, so you don't file a duplicate.",
    has('update_issue') && 'Picking one up: assign it to yourself and set it in-progress.',
    has('update_issue', 'comment') && "Done: set it done and comment what changed and what you didn't check.",
    has('create_issue') && 'Work you leave unfinished, a bug you find in passing: file each as a backlog issue.',
    has('ask', 'comment') &&
      `A question for a person (a decision, an approval, an oracle law), 2 to 4 options with your pick first: when they are in your chat session, ask it there and comment their answer on the issue, so the decision has a record${names.has('record_answer') ? '; if you already asked it with ask, record their answer with record_answer' : ''}. Working unattended, ask it on the issue with ask; their answer shows in questions, get_issue and, with a webhook, wakes you.${names.has('wait') ? ' Without one, wait with the issue key blocks until it comes: call it again with its cursor while it times out.' : ''}`,
  ].filter((step): step is string => !!step)
  return [
    `Tack is an issue tracker. Issues have keys like TCK-12: a project key and a number. Statuses: ${statuses.join(', ')}.`,
    `You are ${you}. Projects: ${ws.projects.map(({ key, name, archived }) => `${key} (${name}${archived ? ', archived' : ''})`).join(', ')}. Labels: ${ws.labels.map((label) => label.name).join(', ') || 'none'}. People: ${ws.users.map((user) => user.name).join(', ')}.`,
    works &&
      [
        `This connection works in ${works.join(' and ')}. Leave the other projects alone unless the task is about them.`,
        has('list_issues') && `Without a project, list_issues searches only ${works.join(' and ')}; project "*" searches every one.`,
      ]
        .filter(Boolean)
        .join(' '),
    steps.map((step, index) => `${index + 1}. ${step}`).join('\n'),
    has('comment') && "Comments are Markdown. Mention someone with @ and their full name. Your changes show in the issue's activity under your name.",
    editable.length &&
      `Long text: ${editable.join(' and ')} take edit, { old, new }, to change one passage (old must occur exactly once), or { new } alone to add a paragraph at the end, so you don't resend the whole text or undo someone else's change.${names.has('update_issue') ? ' Likewise addLabels and removeLabels change single labels where labels replaces the set.' : ''}`,
    !enabled.has('admin') &&
      'Labels, projects and your own picture are managed with the admin toolset (?toolsets=admin on the server URL), which this connection leaves out.',
  ]
    .filter((part) => typeof part === 'string' && part)
    .join('\n\n')
}
