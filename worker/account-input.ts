import type { Parsed } from './issue-input'
import { length, visible } from './text'

export type AccountInput = { name: string; avatarUrl: string | null }

// The signed-in person's own name and picture. Unknown fields are ignored; a field that is present must be valid.
export function parseAccountPatch(body: unknown): Parsed<Partial<AccountInput>> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, error: 'Body must be a JSON object' }
  const input = body as Record<string, unknown>
  const value: Partial<AccountInput> = {}

  if ('name' in input) {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (!visible(name)) return { ok: false, error: 'name must be a non-empty string' }
    if (length(name) > 80) return { ok: false, error: 'name must be at most 80 characters' }
    value.name = name
  }
  if ('avatarUrl' in input) {
    const url = typeof input.avatarUrl === 'string' ? input.avatarUrl.trim() : input.avatarUrl
    // Only https: an http picture is mixed content on the app's page, and other schemes (javascript:, data:) aren't pictures to fetch.
    if (url !== null && (typeof url !== 'string' || length(url) > 2000 || URL.parse(url)?.protocol !== 'https:')) {
      return { ok: false, error: 'avatarUrl must be an https URL of at most 2000 characters, or null' }
    }
    value.avatarUrl = url
  }
  if (Object.keys(value).length === 0) return { ok: false, error: 'Nothing to update' }
  return { ok: true, value }
}

// An email, trimmed, then something@something, at most 254 characters (the most SMTP carries): stricter than
// `pnpm add-user`. Every character must be visible, or `ada<U+200B>@x` would be an account that passes for ada@x.
export function parseEmail(body: unknown): Parsed<{ email: string }> {
  const { email } = (body ?? {}) as Record<string, unknown>
  const trimmed = typeof email === 'string' ? email.trim() : ''
  if (length(trimmed) > 254 || !/^[^@]+@[^@]+$/.test(trimmed) || [...trimmed].some((char) => !visible(char))) {
    return { ok: false, error: "That doesn't look like an email address." }
  }
  return { ok: true, value: { email: trimmed } }
}

// A new account's name, by the rule for your own name, and its password, by the rule for a new one.
export function parseNewAccount(body: unknown): Parsed<{ name: string; password: string }> {
  const { name, password } = (body ?? {}) as Record<string, unknown>
  const parsed = parseAccountPatch({ name })
  if (!parsed.ok) return parsed
  if (typeof password !== 'string') return { ok: false, error: 'password is required' }
  if (password.length < 12) return { ok: false, error: 'Use a password of at least 12 characters.' }
  if (password.length > 1000) return { ok: false, error: 'Use a password of at most 1000 characters.' }
  return { ok: true, value: { name: parsed.value.name!, password } }
}

// Same minimum as `pnpm add-user`, counted as it counts (JavaScript's length). The cap keeps a huge body from costing
// a long hash. A body that isn't an object has neither field.
export function parsePasswordChange(body: unknown): Parsed<{ currentPassword: string; newPassword: string }> {
  const { currentPassword, newPassword } = (body ?? {}) as Record<string, unknown>
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return { ok: false, error: 'currentPassword and newPassword are required' }
  }
  if (newPassword.length < 12) return { ok: false, error: 'Use a new password of at least 12 characters.' }
  if (newPassword.length > 1000) return { ok: false, error: 'Use a new password of at most 1000 characters.' }
  return { ok: true, value: { currentPassword, newPassword } }
}
