// The MCP server at /api/mcp: an agent reads and changes issues, comments and documents as the user its token belongs
// to (migration 0023). Every tool calls the app's own routes, so it meets the same checks and records the same
// activity as a person in the app. Stateless: each request gets its own server and transport.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { z } from 'zod'
import { priorities, statuses } from './issue-input'
import { relationTypes } from './relations'

type Issue = {
  number: number
  key: string
  formerKeys: string[]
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
  updatedAt: string
}
type Workspace = {
  issues: Issue[]
  users: { id: string; name: string }[]
  projects: { id: number; key: string; name: string; archived: boolean; formerKeys: string[] }[]
  labels: { name: string }[]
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
}
type Document = { id: number; title: string; content: string; updatedAt: string }

// A mistake the agent can fix, answered as a tool error rather than a server failure.
class ToolError extends Error {}
const fail = (message: string): never => {
  throw new ToolError(message)
}

const closed = ['done', 'canceled']
const INSTRUCTIONS = `Tack is an issue tracker. Issues have keys like TCK-12: a project key and a number. Statuses: ${statuses.join(', ')}.

1. Call workspace once: it lists the projects, labels, people and statuses.
2. Before filing, list_issues with a query, so you don't file a duplicate.
3. Picking one up: assign it to yourself and set it in-progress.
4. Done: set it done and comment what changed and what you didn't check.
5. Work you leave unfinished, a bug you find in passing, an open question: file each as a backlog issue.

Comments are Markdown. Mention someone with @ and their full name. Your changes show in the issue's activity under your name.`

export async function handleMcp(request: Request, me: { id: string; name: string }, route: (request: Request) => Promise<Response>) {
  const api = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const init = { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }
    const response = await route(new Request(new URL(path, request.url), init))
    const text = await response.text()
    const data = text ? (JSON.parse(text) as unknown) : null
    if (!response.ok) fail((data as { error?: string } | null)?.error ?? `${method} ${path} answered ${response.status}`)
    return data as T
  }

  const workspace = () => api<Workspace>('GET', '/api/issues')
  const issueIn = (ws: Workspace, key: string) => {
    const wanted = key.trim().toUpperCase()
    return ws.issues.find((issue) => issue.key === wanted || issue.formerKeys.includes(wanted)) ?? fail(`No issue ${key}`)
  }
  const projectIn = (ws: Workspace, key: string) => {
    const wanted = key.trim().toUpperCase()
    return (
      ws.projects.find((project) => project.key === wanted || project.formerKeys.includes(wanted)) ??
      fail(`No project ${key}. Projects: ${ws.projects.map((project) => project.key).join(', ')}`)
    )
  }
  // "me", "nobody", a full name or the start of one (a first name), in any case.
  const personIn = (ws: Workspace, who: string | null) => {
    const wanted = who?.trim().toLowerCase()
    if (!wanted || wanted === 'nobody') return null
    if (wanted === 'me') return me.id
    const exact = ws.users.filter((user) => user.name.toLowerCase() === wanted)
    const found = exact.length ? exact : ws.users.filter((user) => user.name.toLowerCase().startsWith(wanted))
    if (found.length !== 1)
      fail(`${found.length ? 'More than one person' : 'Nobody'} matches ${who}. People: ${ws.users.map((user) => user.name).join(', ')}`)
    return found[0]!.id
  }
  const labelsIn = (ws: Workspace, names: string[]) =>
    names.map(
      (name) =>
        ws.labels.find((label) => label.name.toLowerCase() === name.trim().toLowerCase())?.name ??
        fail(`No label ${name}. Labels: ${ws.labels.map((label) => label.name).join(', ')}`),
    )

  const nameOf = (ws: Workspace, id: string | null) => (id ? (ws.users.find((user) => user.id === id)?.name ?? id) : undefined)
  const keyOf = (ws: Workspace, number: number | null) => (number ? ws.issues.find((issue) => issue.number === number)?.key : undefined)
  const summary = (ws: Workspace, issue: Issue) => ({
    key: issue.key,
    title: issue.title,
    status: issue.status,
    priority: issue.priority,
    assignee: nameOf(ws, issue.assigneeId),
    labels: issue.labels.length ? issue.labels : undefined,
    dueDate: issue.dueDate ?? undefined,
    parent: keyOf(ws, issue.parentNumber),
  })

  const server = new McpServer({ name: 'tack', version: '1.0.0' }, { instructions: INSTRUCTIONS })
  const tool = <Shape extends z.ZodRawShape>(
    name: string,
    description: string,
    inputSchema: Shape,
    run: (args: z.infer<z.ZodObject<Shape>>) => Promise<unknown>,
    readOnly = false,
  ) =>
    server.registerTool(name, { description, inputSchema, annotations: { readOnlyHint: readOnly } }, (async (args: z.infer<z.ZodObject<Shape>>) => {
      try {
        return { content: [{ type: 'text' as const, text: JSON.stringify(await run(args), null, 1) }] }
      } catch (cause) {
        if (cause instanceof ToolError) return { content: [{ type: 'text' as const, text: cause.message }], isError: true }
        throw cause
      }
    }) as never)

  const key = z.string().describe('An issue key, like TCK-12')
  const who = z.string().nullable().describe('"me", a person\'s name (a first name will do), or null for nobody')

  tool(
    'workspace',
    'Who you are, the projects (by key), labels, people, statuses, priorities and relation types.',
    {},
    async () => {
      const ws = await workspace()
      return {
        you: me.name,
        projects: ws.projects.map(({ key, name, archived }) => ({ key, name, archived: archived || undefined })),
        labels: ws.labels.map((label) => label.name),
        people: ws.users.map((user) => user.name),
        statuses,
        priorities,
        relationTypes,
      }
    },
    true,
  )

  tool(
    'list_issues',
    'Issues, most recently updated first. Done and canceled ones only with includeClosed or a status filter.',
    {
      project: z.string().optional().describe('A project key'),
      status: z.array(z.enum(statuses)).optional(),
      assignee: z.string().optional().describe('"me", "nobody" or a person\'s name'),
      label: z.string().optional(),
      query: z.string().optional().describe('Words that must all appear in the title or description'),
      includeClosed: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).default(50),
    },
    async ({ project, status, assignee, label, query, includeClosed, limit }) => {
      const ws = await workspace()
      const projectId = project === undefined ? undefined : projectIn(ws, project).id
      const assigneeId = assignee === undefined ? undefined : personIn(ws, assignee)
      const [labelName] = label === undefined ? [] : labelsIn(ws, [label])
      const words = query?.toLowerCase().split(/\s+/).filter(Boolean) ?? []
      const found = ws.issues
        .filter(
          (issue) =>
            (projectId === undefined || issue.projectId === projectId) &&
            (status ? status.includes(issue.status as (typeof statuses)[number]) : includeClosed || !closed.includes(issue.status)) &&
            (assigneeId === undefined || issue.assigneeId === assigneeId) &&
            (labelName === undefined || issue.labels.includes(labelName)) &&
            words.every((word) => `${issue.title}\n${issue.description}`.toLowerCase().includes(word)),
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return { total: found.length, issues: found.slice(0, limit).map((issue) => summary(ws, issue)) }
    },
    true,
  )

  tool(
    'get_issue',
    'One issue in full: description, sub-issues, relations, linked document ids, pull requests, commits that mention it and its activity with comments.',
    { key },
    async ({ key }) => {
      const ws = await workspace()
      const issue = issueIn(ws, key)
      const [events, pullRequests, commits] = await Promise.all([
        api<Event[]>('GET', `/api/issues/${issue.number}/activity`),
        api<unknown[]>('GET', `/api/issues/${issue.number}/pull-requests`),
        api<unknown[]>('GET', `/api/issues/${issue.number}/commits`),
      ])
      const brief = (number: number) => {
        const other = ws.issues.find((candidate) => candidate.number === number)
        return other && { key: other.key, title: other.title, status: other.status }
      }
      return {
        ...summary(ws, issue),
        project: ws.projects.find((project) => project.id === issue.projectId)?.key,
        description: issue.description,
        subIssues: ws.issues.filter((child) => child.parentNumber === issue.number).map((child) => brief(child.number)),
        relations: issue.relations.map((relation) => ({ type: relation.type, ...brief(relation.number) })),
        documents: issue.documents,
        pullRequests,
        commits,
        activity: events.map(({ id, kind, userId, body, from, to, createdAt, parentId }) =>
          kind === 'comment'
            ? { id, kind, by: nameOf(ws, userId), at: createdAt, replyTo: parentId ?? undefined, body }
            : kind === 'assignee'
              ? { kind, by: nameOf(ws, userId), at: createdAt, from: nameOf(ws, from as string | null), to: nameOf(ws, to as string | null) }
              : { kind, by: nameOf(ws, userId), at: createdAt, from, to },
        ),
      }
    },
    true,
  )

  const fields = {
    title: z.string().optional(),
    description: z.string().optional().describe('Markdown'),
    status: z.enum(statuses).optional(),
    priority: z.enum(priorities).optional(),
    assignee: who.optional(),
    labels: z.array(z.string()).optional().describe('Existing label names; on an update, the whole new set'),
    dueDate: z.string().nullable().optional().describe('YYYY-MM-DD, or null for none'),
    parent: z.string().nullable().optional().describe('The key of the issue this is a sub-issue of, or null for none'),
    project: z.string().optional().describe('A project key'),
  }
  // The route's body for the fields given: names become ids, keys numbers.
  const bodyFor = (ws: Workspace, args: { [field in keyof typeof fields]?: z.infer<(typeof fields)[field]> }) => {
    const { assignee, labels, parent, project, ...rest } = args
    return {
      ...rest,
      ...(assignee !== undefined && { assigneeId: personIn(ws, assignee) }),
      ...(labels !== undefined && { labels: labelsIn(ws, labels) }),
      ...(parent !== undefined && { parentNumber: parent === null ? null : issueIn(ws, parent).number }),
      ...(project !== undefined && { projectId: projectIn(ws, project).id }),
    }
  }

  tool(
    'create_issue',
    'Creates an issue. Without a project it goes in the first open one; status defaults to todo, priority to none.',
    { ...fields, title: z.string() },
    async (args) => {
      const ws = await workspace()
      const created = await api<Issue>('POST', '/api/issues', { status: 'todo', priority: 'none', ...bodyFor(ws, args) })
      return summary({ ...ws, issues: [...ws.issues, created] }, created)
    },
  )

  tool('update_issue', 'Changes the fields given and leaves the rest.', { key, ...fields }, async ({ key, ...args }) => {
    const ws = await workspace()
    const updated = await api<Issue>('PATCH', `/api/issues/${issueIn(ws, key).number}`, bodyFor(ws, args))
    return summary(ws, updated)
  })

  tool(
    'comment',
    'Adds a Markdown comment to an issue, or a reply to one of its comments.',
    { key, body: z.string(), replyTo: z.number().int().optional().describe('The id of a comment, from get_issue') },
    async ({ key, body, replyTo }) => {
      const ws = await workspace()
      const created = await api<Event>('POST', `/api/issues/${issueIn(ws, key).number}/comments`, { body, parentId: replyTo })
      return { id: created.id }
    },
  )

  tool(
    'relate',
    'Sets how two issues relate, read from the first ("TCK-1 blocked-by TCK-2"), or removes their relation with type none.',
    { key, type: z.enum([...relationTypes, 'none']), other: key },
    async ({ key, type, other }) => {
      const ws = await workspace()
      const path = `/api/issues/${issueIn(ws, key).number}/relations/${issueIn(ws, other).number}`
      await (type === 'none' ? api('DELETE', path) : api('PUT', path, { type }))
      return { ok: true }
    },
  )

  tool(
    'inbox',
    'What you were told about: mentions, replies, and changes to issues assigned to you. Unread only unless all is true.',
    { all: z.boolean().optional(), markRead: z.boolean().optional().describe('Mark the issues listed as read') },
    async ({ all, markRead }) => {
      const today = new Date().toISOString().slice(0, 10)
      type Item = { reason: string; readAt: string | null; issue: { number: number; key: string; title: string; status: string }; event: Event }
      const items = (await api<Item[]>('GET', `/api/inbox?today=${today}`)).filter((item) => all || !item.readAt).slice(0, 50)
      if (markRead && items.length) await api('PATCH', '/api/inbox', { issues: [...new Set(items.map((item) => item.issue.number))], read: true })
      const ws = await workspace()
      return items.map(({ reason, readAt, issue, event }) => ({
        key: issue.key,
        title: issue.title,
        status: issue.status,
        reason,
        read: !!readAt,
        what: event.kind,
        by: nameOf(ws, event.userId),
        at: event.createdAt,
        body: event.body ?? undefined,
      }))
    },
  )

  tool(
    'list_documents',
    'Documents (Markdown pages), most recently updated first.',
    {},
    async () => (await api<Document[]>('GET', '/api/documents')).map(({ id, title, updatedAt }) => ({ id, title, updatedAt })),
    true,
  )

  tool(
    'get_document',
    'One document with its Markdown content.',
    { id: z.number().int() },
    async ({ id }) => {
      const found = (await api<Document[]>('GET', '/api/documents')).find((document) => document.id === id) ?? fail(`No document ${id}`)
      return { id: found.id, title: found.title, content: found.content, updatedAt: found.updatedAt }
    },
    true,
  )

  tool(
    'write_document',
    'Creates a document, or with an id changes its title or content (content replaces the whole text).',
    { id: z.number().int().optional(), title: z.string().optional(), content: z.string().optional().describe('Markdown') },
    async ({ id, ...change }) => {
      const saved = await api<Document>(id === undefined ? 'POST' : 'PATCH', id === undefined ? '/api/documents' : `/api/documents/${id}`, change)
      return { id: saved.id, title: saved.title }
    },
  )

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  await server.connect(transport)
  return transport.handleRequest(request)
}
