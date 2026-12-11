import { length, visible } from './text'

// Mirrors the Status and Priority types in src/data/issues.ts and the CHECKs in migrations/0003_in_review_status.sql.
export const statuses = ['backlog', 'todo', 'in-progress', 'in-review', 'done', 'canceled'] as const
export const priorities = ['none', 'urgent', 'high', 'medium', 'low'] as const

export type IssueInput = {
  title: string
  description: string
  status: (typeof statuses)[number]
  priority: (typeof priorities)[number]
  assigneeId: string | null
  // The issue this one is a sub-issue of.
  parentNumber: number | null
}

// A patch can also replace the issue's labels, by name, and its linked documents, by id. They live in issue_labels
// and issue_documents, not in issues columns.
export type IssuePatch = Partial<IssueInput> & { labels?: string[]; documents?: number[] }

// Mirrors LabelColor in src/data/issues.ts and the CHECK in migrations/0001_issues.sql.
export const labelColors = ['red', 'orange', 'green', 'blue', 'purple', 'gray'] as const

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const isLabelName = (name: unknown): name is string =>
  typeof name === 'string' && visible(name) && length(name.trim()) <= 40

export function parseNewLabel(body: unknown): Parsed<{ name: string; color?: (typeof labelColors)[number] }> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const { name, color } = body as Record<string, unknown>
  if (!isLabelName(name)) return { ok: false, error: 'name must be 1 to 40 characters' }
  if (color !== undefined && !isOneOf(labelColors, color)) return { ok: false, error: `color must be one of ${labelColors.join(', ')}` }
  return { ok: true, value: { name: name.trim(), color } }
}

// A comment on an issue: text with something to see, stored trimmed.
export function parseComment(body: unknown): Parsed<string> {
  const text = typeof body === 'object' && body !== null && 'body' in body && typeof body.body === 'string' ? body.body.trim() : ''
  if (!visible(text)) return { ok: false, error: 'body must be a non-empty string' }
  if (length(text) > 10_000) return { ok: false, error: 'body must be at most 10000 characters' }
  return { ok: true, value: text }
}

// A new comment, or a reply when parentId names the comment it answers.
export function parseNewComment(body: unknown): Parsed<{ body: string; parentId: number | null }> {
  const parsed = parseComment(body)
  if (!parsed.ok) return parsed
  const parentId = (body as { parentId?: unknown }).parentId ?? null
  if (parentId !== null && !(typeof parentId === 'number' && Number.isInteger(parentId) && parentId > 0)) {
    return { ok: false, error: 'parentId must be a comment id or null' }
  }
  return { ok: true, value: { body: parsed.value, parentId } }
}

// A reaction is one emoji: pictographs, with the joiners, skin tones and variation selectors that build one,
// at most 16 characters (the longest family and flag sequences fit).
export function parseReaction(body: unknown): Parsed<string> {
  const emoji = typeof body === 'object' && body !== null && 'emoji' in body && typeof body.emoji === 'string' ? body.emoji : ''
  const isEmoji =
    /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200D\uFE0F]+$/u.test(emoji) && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(emoji)
  if (!isEmoji || length(emoji) > 16) return { ok: false, error: 'emoji must be one emoji' }
  return { ok: true, value: emoji }
}

const isNumber = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T)

// Checks a request body field by field. Unknown fields are ignored; a field that is present must be valid.
function parseFields(body: unknown): Parsed<IssuePatch> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const input = body as Record<string, unknown>
  const value: IssuePatch = {}

  if ('title' in input) {
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!visible(title)) return { ok: false, error: 'title must be a non-empty string' }
    if (length(title) > 200) return { ok: false, error: 'title must be at most 200 characters' }
    value.title = title
  }
  if ('description' in input) {
    if (typeof input.description !== 'string') return { ok: false, error: 'description must be a string' }
    if (length(input.description) > 10_000) return { ok: false, error: 'description must be at most 10000 characters' }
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
  if ('labels' in input) {
    const labels = input.labels
    if (!Array.isArray(labels) || labels.length > 20 || !labels.every(isLabelName)) {
      return { ok: false, error: 'labels must be a list of up to 20 label names' }
    }
    value.labels = [...new Set(labels.map((name) => name.trim()))]
  }
  if ('documents' in input) {
    const ids = input.documents
    if (!Array.isArray(ids) || ids.length > 20 || !ids.every(isNumber)) {
      return { ok: false, error: 'documents must be a list of up to 20 document ids' }
    }
    value.documents = [...new Set(ids)]
  }
  if ('parentNumber' in input) {
    const parent = input.parentNumber
    if (parent !== null && !isNumber(parent)) return { ok: false, error: 'parentNumber must be an issue number or null' }
    value.parentNumber = parent
  }
  return { ok: true, value }
}

// A new issue keeps the labels and documents its body names, as a patch does.
export type NewIssue = IssueInput & Pick<IssuePatch, 'labels' | 'documents'>

export function parseNewIssue(body: unknown): Parsed<NewIssue> {
  const parsed = parseFields(body)
  if (!parsed.ok) return parsed
  const { title, status, priority, description = '', assigneeId = null, parentNumber = null, ...links } = parsed.value
  if (title === undefined || status === undefined || priority === undefined) {
    return { ok: false, error: 'title, status and priority are required' }
  }
  return { ok: true, value: { title, description, status, priority, assigneeId, parentNumber, ...links } }
}

export function parseIssuePatch(body: unknown): Parsed<IssuePatch> {
  const parsed = parseFields(body)
  if (parsed.ok && Object.keys(parsed.value).length === 0) return { ok: false, error: 'Nothing to update' }
  return parsed
}
