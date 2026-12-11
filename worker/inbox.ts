import type { Parsed } from './issue-input'

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A letter, accent mark or digit: a mention can't start or end inside a word.
const wordPart = '[\\p{L}\\p{M}\\p{N}]'

// The people a comment mentions: "@" and their full name, in any case, standing as its own word, as the composer's
// picker inserts it. Longer names are tried first, so "@Ada Lovelace" never counts as a mention of an "Ada". Everyone
// with the mentioned name is told. Case is compared by the regex alone: toLowerCase disagrees with it (ſ, İ).
export function mentionedIds(body: string, users: { id: string; name: string }[]): string[] {
  if (users.length === 0) return []
  const names = [...new Set(users.map((user) => user.name))].sort((a, b) => b.length - a.length).map(escape)
  const pattern = new RegExp(`(?<!${wordPart})@(${names.join('|')})(?!${wordPart})`, 'giu')
  const ids = new Set<string>()
  for (const [, name] of body.matchAll(pattern)) {
    const same = new RegExp(`^${escape(name!)}$`, 'iu')
    for (const user of users) if (same.test(user.name)) ids.add(user.id)
  }
  return [...ids]
}

// PATCH /api/inbox: marks everything you were told about these issues read, or unread.
export function parseInboxUpdate(body: unknown): Parsed<{ issues: number[]; read: boolean }> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const { issues, read } = body as Record<string, unknown>
  if (!Array.isArray(issues) || issues.length === 0 || issues.length > 500 || !issues.every((n) => Number.isInteger(n) && n > 0)) {
    return { ok: false, error: 'issues must be a list of 1 to 500 issue numbers' }
  }
  if (typeof read !== 'boolean') return { ok: false, error: 'read must be true or false' }
  return { ok: true, value: { issues: [...new Set(issues as number[])], read } }
}
