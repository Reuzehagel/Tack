import { length, visible } from './text'

// The source of the client's Status and Priority types; schema.test.ts checks them against the CHECKs.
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
  // A day written YYYY-MM-DD, with no time or time zone, or null for none.
  dueDate: string | null
}

// One passage of a text, old, replaced by new; without old, new added as a paragraph at the end. The Worker applies it
// in SQL, so a change saved meanwhile isn't lost.
export type Edit = { old?: string; new: string }

// A patch can also replace the issue's labels, by name, and its linked documents, by id. They live in issue_labels
// and issue_documents, not in issues columns. It can instead edit the description, and add or remove single labels.
export type IssuePatch = Partial<IssueInput> & {
  labels?: string[]
  documents?: number[]
  projectId?: number
  sortOrder?: number
  edit?: Edit
  addLabels?: string[]
  removeLabels?: string[]
}

// The source of the client's LabelColor; schema.test.ts checks it against the CHECK.
export const labelColors = ['red', 'orange', 'green', 'blue', 'purple', 'gray'] as const

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const isLabelName = (name: unknown): name is string => typeof name === 'string' && visible(name) && length(name.trim()) <= 40

const isObject = (body: unknown): body is Record<string, unknown> => typeof body === 'object' && body !== null && !Array.isArray(body)

// Up to 20 label names, stored trimmed, each once; undefined when the list breaks that.
const labelList = (labels: unknown) =>
  Array.isArray(labels) && labels.length <= 20 && labels.every(isLabelName) ? [...new Set(labels.map((name) => name.trim()))] : undefined

// An edit of a text whose limit is max code points: new within it, old left out or with something in it, both as sent.
export function parseEdit(edit: unknown, max: number): Parsed<Edit> {
  const { old, new: text } = isObject(edit) ? edit : {}
  if (typeof text !== 'string' || !(old === undefined || (typeof old === 'string' && old))) {
    return { ok: false, error: 'edit must be { old, new }: new a string, old left out or a non-empty string' }
  }
  if (length(text) > max) return { ok: false, error: `edit.new must be at most ${max} characters` }
  return { ok: true, value: old === undefined ? { new: text } : { old, new: text } }
}

export function parseNewLabel(body: unknown): Parsed<{ name: string; color?: (typeof labelColors)[number] }> {
  if (!isObject(body)) return { ok: false, error: 'Body must be a JSON object' }
  const { name, color } = body
  if (!isLabelName(name)) return { ok: false, error: 'name must be 1 to 40 characters' }
  if (color !== undefined && !isOneOf(labelColors, color)) return { ok: false, error: `color must be one of ${labelColors.join(', ')}` }
  return { ok: true, value: { name: name.trim(), color } }
}

// A change to a label: a new name by the new label's rule, a color, or both. Only the fields present come back.
export function parseLabelPatch(body: unknown): Parsed<{ name?: string; color?: (typeof labelColors)[number] }> {
  if (!isObject(body)) return { ok: false, error: 'Body must be a JSON object' }
  const value: { name?: string; color?: (typeof labelColors)[number] } = {}
  if ('name' in body) {
    if (!isLabelName(body.name)) return { ok: false, error: 'name must be 1 to 40 characters' }
    value.name = body.name.trim()
  }
  if ('color' in body) {
    if (!isOneOf(labelColors, body.color)) return { ok: false, error: `color must be one of ${labelColors.join(', ')}` }
    value.color = body.color
  }
  if (!('name' in body) && !('color' in body)) return { ok: false, error: 'Nothing to update' }
  return { ok: true, value }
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

// A question is a comment with 2 to 4 options, the asker's pick first, for one person to answer (TCK-28).
export type QuestionOption = { label: string; reason: string }
export type NewQuestion = { body: string; options: QuestionOption[]; askedOf: string; blocking: boolean }
export type Answer = { option: number } | { body: string }

const isText = (raw: unknown, max: number): raw is string => typeof raw === 'string' && visible(raw.trim()) && length(raw.trim()) <= max

// Its text follows the comment rules; labels and reasons are stored trimmed, no two labels the same ignoring case.
export function parseNewQuestion(body: unknown): Parsed<NewQuestion> {
  const text = parseComment(body)
  if (!text.ok) return text
  const { options, askedOf, blocking = true } = body as Record<string, unknown>
  const valid =
    Array.isArray(options) &&
    options.length >= 2 &&
    options.length <= 4 &&
    options.every((option) => isObject(option) && isText(option.label, 80) && isText(option.reason, 200))
  const value = valid ? options.map((option) => ({ label: option.label.trim(), reason: option.reason.trim() })) : []
  if (!valid || new Set(value.map((option) => option.label.toLowerCase())).size < value.length) {
    return {
      ok: false,
      error: 'options must be 2 to 4 options, each with a label of at most 80 characters and a reason of at most 200, no two labels the same',
    }
  }
  if (typeof askedOf !== 'string' || !askedOf) return { ok: false, error: "askedOf must be a person's id" }
  if (typeof blocking !== 'boolean') return { ok: false, error: 'blocking must be true or false' }
  return { ok: true, value: { body: text.value, options: value, askedOf, blocking } }
}

// An answer is one of the question's options, by index, or the person's own words by the comment rules: a field
// that is present counts as sent, so { option: null, body } is both and refused.
export function parseAnswer(body: unknown, optionCount: number): Parsed<Answer> {
  const fields = isObject(body) ? body : {}
  if ('option' in fields === 'body' in fields) return { ok: false, error: 'Send exactly one of option or body' }
  if ('body' in fields) {
    const text = parseComment(fields)
    return text.ok ? { ok: true, value: { body: text.value } } : text
  }
  const option = fields.option
  if (!(Number.isInteger(option) && (option as number) >= 0 && (option as number) < optionCount)) {
    return { ok: false, error: `option must be a whole number from 0 to ${optionCount - 1}` }
  }
  return { ok: true, value: { option: option as number } }
}

// A reaction is one emoji on Unicode's list of recommended emoji, as the runtime knows it: a keycap, a flag or a lone
// skin tone is one, two emoji are not. The emoji text is part of comment_reactions' key, so ❤ and ❤️ would split.
export function parseReaction(body: unknown): Parsed<string> {
  const emoji = typeof body === 'object' && body !== null && 'emoji' in body && typeof body.emoji === 'string' ? body.emoji : ''
  if (!/^\p{RGI_Emoji}$/v.test(emoji)) return { ok: false, error: 'emoji must be one emoji' }
  return { ok: true, value: emoji }
}

const isNumber = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0

const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T)

// Checks a request body field by field. Unknown fields are ignored; a field that is present must be valid.
function parseFields(input: unknown): Parsed<IssuePatch> {
  if (!isObject(input)) return { ok: false, error: 'Body must be a JSON object' }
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
    value.labels = labelList(input.labels)
    if (!value.labels) return { ok: false, error: 'labels must be a list of up to 20 label names' }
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
  if ('dueDate' in input) {
    const day = input.dueDate
    // A day written YYYY-MM-DD that exists, from year 0001: Date writes only those back unchanged, rolling a day that
    // doesn't exist into the next month (2026-02-30 is March 2) and anything else into null.
    const written = new Date(`${day}T00:00:00Z`).toJSON()
    if (day !== null && (written?.slice(0, 10) !== day || written.startsWith('0000'))) {
      return { ok: false, error: 'dueDate must be a date like 2026-12-31, or null' }
    }
    value.dueDate = day as string | null
  }
  // An issue always has a project, so null is refused; a new issue without one goes to the first open project.
  if ('projectId' in input) {
    if (!isNumber(input.projectId)) return { ok: false, error: 'projectId must be a project id' }
    value.projectId = input.projectId
  }
  // A place in Manual ordering. isFinite also refuses anything that isn't a number, without converting it.
  if ('sortOrder' in input) {
    if (!Number.isFinite(input.sortOrder)) return { ok: false, error: 'sortOrder must be a number' }
    value.sortOrder = input.sortOrder as number
  }
  return { ok: true, value }
}

// A new issue keeps the labels, documents, project and place (sortOrder) its body names, as a patch does.
export type NewIssue = IssueInput & Pick<IssuePatch, 'labels' | 'documents' | 'projectId' | 'sortOrder'>

export function parseNewIssue(body: unknown): Parsed<NewIssue> {
  const parsed = parseFields(body)
  if (!parsed.ok) return parsed
  const { title, status, priority, description = '', assigneeId = null, parentNumber = null, dueDate = null, ...links } = parsed.value
  if (title === undefined || status === undefined || priority === undefined) {
    return { ok: false, error: 'title, status and priority are required' }
  }
  return { ok: true, value: { title, description, status, priority, assigneeId, parentNumber, dueDate, ...links } }
}

// A patch also takes edit, addLabels and removeLabels, which a new issue ignores; none sets a value both ways.
export function parseIssuePatch(body: unknown): Parsed<IssuePatch> {
  const parsed = parseFields(body)
  if (!parsed.ok) return parsed
  const input = body as Record<string, unknown>
  const value = parsed.value
  for (const field of ['addLabels', 'removeLabels'] as const) {
    if (!(field in input)) continue
    value[field] = labelList(input[field])
    if (!value[field]) return { ok: false, error: `${field} must be a list of up to 20 label names` }
  }
  if ('edit' in input) {
    const edit = parseEdit(input.edit, 10_000)
    if (!edit.ok) return edit
    value.edit = edit.value
  }
  if (value.edit && 'description' in value) return { ok: false, error: 'Give description or edit, not both' }
  if (value.labels && (value.addLabels || value.removeLabels)) return { ok: false, error: 'Give labels, or addLabels and removeLabels, not both' }
  if (Object.keys(value).length === 0) return { ok: false, error: 'Nothing to update' }
  return parsed
}
// A project: a name like a label's, and the key its issues' keys start with (WEB-1), stored uppercase. Each rule gives
// what's stored, or undefined when the value breaks it.
const projectName = (name: unknown) => (isLabelName(name) ? name.trim() : undefined)
const projectKey = (key: unknown) => {
  const stored = typeof key === 'string' ? key.trim().toUpperCase() : ''
  return /^[A-Z][A-Z0-9]{1,4}$/.test(stored) ? stored : undefined
}
const PROJECT_NAME_ERROR = 'name must be 1 to 40 characters'
const PROJECT_KEY_ERROR = 'key must be 2 to 5 letters or digits, starting with a letter'

export function parseNewProject(body: unknown): Parsed<{ name: string; key: string }> {
  if (!isObject(body)) return { ok: false, error: 'Body must be a JSON object' }
  const name = projectName(body.name)
  if (name === undefined) return { ok: false, error: PROJECT_NAME_ERROR }
  const key = projectKey(body.key)
  if (key === undefined) return { ok: false, error: PROJECT_KEY_ERROR }
  return { ok: true, value: { name, key } }
}

export type ProjectPatch = { name?: string; key?: string; archived?: boolean }

// Renames, rekeys, archives or unarchives a project: only the fields sent, so a rename never unarchives it.
export function parseProjectPatch(body: unknown): Parsed<ProjectPatch> {
  if (!isObject(body)) return { ok: false, error: 'Body must be a JSON object' }
  const value: ProjectPatch = {}
  if ('name' in body) {
    value.name = projectName(body.name)
    if (value.name === undefined) return { ok: false, error: PROJECT_NAME_ERROR }
  }
  if ('key' in body) {
    value.key = projectKey(body.key)
    if (value.key === undefined) return { ok: false, error: PROJECT_KEY_ERROR }
  }
  if ('archived' in body) {
    if (typeof body.archived !== 'boolean') return { ok: false, error: 'archived must be true or false' }
    value.archived = body.archived
  }
  return Object.keys(value).length === 0 ? { ok: false, error: 'Nothing to update' } : { ok: true, value }
}
