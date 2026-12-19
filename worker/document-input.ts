import { parseEdit, type Edit, type Parsed } from './issue-input'
import { length, visible } from './text'

// The source of the client's DocumentColor; schema.test.ts checks it against the CHECK.
export const documentColors = ['blue', 'purple', 'green', 'orange', 'red'] as const

export type DocumentInput = {
  title: string
  content: string
  // An icon name the app knows; one it doesn't know shows as the plain page. null is the plain page.
  icon: string | null
  // null is gray.
  color: (typeof documentColors)[number] | null
}

// Checks a request body field by field. Unknown fields are ignored; a field that is present must be valid.
export function parseDocumentFields(body: unknown): Parsed<Partial<DocumentInput>> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const input = body as Record<string, unknown>
  const value: Partial<DocumentInput> = {}

  if ('title' in input) {
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!visible(title)) return { ok: false, error: 'title must be a non-empty string' }
    if (length(title) > 200) return { ok: false, error: 'title must be at most 200 characters' }
    value.title = title
  }
  if ('content' in input) {
    if (typeof input.content !== 'string') return { ok: false, error: 'content must be a string' }
    if (length(input.content) > 100_000) return { ok: false, error: 'content must be at most 100000 characters' }
    value.content = input.content
  }
  if ('icon' in input) {
    if (input.icon !== null && (typeof input.icon !== 'string' || !/^[a-z0-9-]{1,40}$/.test(input.icon))) {
      return { ok: false, error: 'icon must be an icon name or null' }
    }
    value.icon = input.icon
  }
  if ('color' in input) {
    if (input.color !== null && !documentColors.includes(input.color as never)) {
      return { ok: false, error: `color must be one of ${documentColors.join(', ')}, or null` }
    }
    value.color = input.color as DocumentInput['color']
  }
  return { ok: true, value }
}

// A new document may come with nothing: it starts as "Untitled", empty, with the plain page icon. A JSON null is a body,
// and is refused like any other that is not an object.
export function parseNewDocument(body: unknown): Parsed<DocumentInput> {
  const parsed = parseDocumentFields(body === undefined ? {} : body)
  if (!parsed.ok) return parsed
  const { title = 'Untitled', content = '', icon = null, color = null } = parsed.value
  return { ok: true, value: { title, content, icon, color } }
}

// A patch can instead edit one passage of the content, which the Worker applies in SQL; a new document ignores edit.
export function parseDocumentPatch(body: unknown): Parsed<Partial<DocumentInput> & { edit?: Edit }> {
  const parsed = parseDocumentFields(body)
  if (!parsed.ok) return parsed
  const value: Partial<DocumentInput> & { edit?: Edit } = parsed.value
  if ('edit' in (body as object)) {
    const edit = parseEdit((body as { edit: unknown }).edit, 100_000)
    if (!edit.ok) return edit
    if ('content' in value) return { ok: false, error: 'Give content or edit, not both' }
    value.edit = edit.value
  }
  return Object.keys(value).length === 0 ? { ok: false, error: 'Nothing to update' } : { ok: true, value }
}
