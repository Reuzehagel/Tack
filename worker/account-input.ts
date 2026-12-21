import { type Parsed, isObject } from './issue-input'
import { maxName, maxUrl, minPassword } from './limits'
import { length, visible } from './text'

type AccountInput = { name: string; avatarUrl: string | null }

// The signed-in person's own name and picture. Unknown fields are ignored; a field that is present must be valid.
export function parseAccountPatch(body: unknown): Parsed<Partial<AccountInput>> {
  if (!isObject(body)) return { ok: false, error: 'Body must be a JSON object' }
  const value: Partial<AccountInput> = {}

  if ('name' in body) {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (!visible(name)) return { ok: false, error: 'name must be a non-empty string' }
    if (length(name) > maxName) return { ok: false, error: `name must be at most ${maxName} characters` }
    value.name = name
  }
  if ('avatarUrl' in body) {
    const url = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : body.avatarUrl
    // Only https: an http picture is mixed content on the app's page, and other schemes (javascript:, data:) aren't pictures to fetch.
    if (url !== null && (typeof url !== 'string' || length(url) > maxUrl || URL.parse(url)?.protocol !== 'https:')) {
      return { ok: false, error: `avatarUrl must be an https URL of at most ${maxUrl} characters, or null` }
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

export function parseNewAccount(body: unknown): Parsed<{ name: string; password: string }> {
  const { name, password } = (body ?? {}) as Record<string, unknown>
  const parsed = parseAccountPatch({ name })
  if (!parsed.ok) return parsed
  if (typeof password !== 'string') return { ok: false, error: 'password is required' }
  if (password.length < minPassword) return { ok: false, error: `Use a password of at least ${minPassword} characters.` }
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
  if (newPassword.length < minPassword) return { ok: false, error: `Use a new password of at least ${minPassword} characters.` }
  if (newPassword.length > 1000) return { ok: false, error: 'Use a new password of at most 1000 characters.' }
  return { ok: true, value: { currentPassword, newPassword } }
}
