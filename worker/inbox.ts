import type { Parsed } from './issue-input'

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// The people a comment mentions: "@" and their full name, in any case, standing as its own word, as the composer's
// picker inserts it. Longer names are tried first, so "@Ada Lovelace" never counts as a mention of an "Ada".
export function mentionedIds(body: string, users: { id: string; name: string }[]): string[] {
  if (users.length === 0) return []
  const byName = new Map(users.map((user) => [user.name.toLowerCase(), user.id]))
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map(escape)
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])@(${names.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  return [...new Set([...body.matchAll(pattern)].map((match) => byName.get(match[1]!.toLowerCase())!))]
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
