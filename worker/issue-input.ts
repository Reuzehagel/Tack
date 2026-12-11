// Mirrors the Status and Priority types in src/data/issues.ts and the CHECKs in migrations/0001_issues.sql.
export const statuses = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled'] as const
export const priorities = ['none', 'urgent', 'high', 'medium', 'low'] as const

export type IssueInput = {
  title: string
  description: string
  status: (typeof statuses)[number]
  priority: (typeof priorities)[number]
  assigneeId: string | null
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T)

// Checks a request body field by field. Unknown fields are ignored; a field that is present must be valid.
function parseFields(body: unknown): Parsed<Partial<IssueInput>> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const input = body as Record<string, unknown>
  const value: Partial<IssueInput> = {}

  if ('title' in input) {
    if (typeof input.title !== 'string' || !input.title.trim()) return { ok: false, error: 'title must be a non-empty string' }
    if (input.title.length > 200) return { ok: false, error: 'title must be at most 200 characters' }
    value.title = input.title.trim()
  }
  if ('description' in input) {
    if (typeof input.description !== 'string') return { ok: false, error: 'description must be a string' }
    if (input.description.length > 10_000) return { ok: false, error: 'description must be at most 10000 characters' }
    value.description = input.description
  }
  if ('status' in input) {
    if (!isOneOf(statuses, input.status)) return { ok: false, error: `status must be one of ${statuses.join(', ')}` }
    value.status = input.status
  }
  if ('priority' in input) {
    if (!isOneOf(priorities, input.priority)) return { ok: false, error: `priority must be one of ${priorities.join(', ')}` }
    value.priority = input.priority
  }
  if ('assigneeId' in input) {
    const id = input.assigneeId
    if (id !== null && (typeof id !== 'string' || !id || id.length > 64)) return { ok: false, error: 'assigneeId must be a string or null' }
    value.assigneeId = id
  }
  return { ok: true, value }
}

export function parseNewIssue(body: unknown): Parsed<IssueInput> {
  const parsed = parseFields(body)
  if (!parsed.ok) return parsed
  const { title, status, priority, description = '', assigneeId = null } = parsed.value
  if (title === undefined || status === undefined || priority === undefined) {
    return { ok: false, error: 'title, status and priority are required' }
  }
  return { ok: true, value: { title, description, status, priority, assigneeId } }
}

export function parseIssuePatch(body: unknown): Parsed<Partial<IssueInput>> {
  const parsed = parseFields(body)
  if (parsed.ok && Object.keys(parsed.value).length === 0) return { ok: false, error: 'Nothing to update' }
  return parsed
}
