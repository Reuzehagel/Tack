// Text typed and not stored yet, kept for this tab by name. sessionStorage survives a reload and signing in again, and
// unlike localStorage it's never another tab's half-written copy.
const prefix = 'tack-draft:'
const owner = 'tack-drafts-of'
// What storage had no room for, kept until the page goes.
const overflow = new Map<string, string>()
let ended = false

export function readDraft<T>(key: string): T | undefined {
  try {
    const kept = overflow.get(key) ?? sessionStorage.getItem(prefix + key)
    return kept === null ? undefined : (JSON.parse(kept) as T)
  } catch {
    return undefined
  }
}

export function writeDraft(key: string, draft: unknown) {
  if (ended) return
  const text = JSON.stringify(draft)
  overflow.delete(key)
  try {
    sessionStorage.setItem(prefix + key, text)
  } catch {
    // Storage is full or off.
    overflow.set(key, text)
  }
}

export function clearDraft(key: string) {
  overflow.delete(key)
  try {
    sessionStorage.removeItem(prefix + key)
  } catch {
    // Storage is off.
  }
}

function clearAll() {
  overflow.clear()
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(prefix)) sessionStorage.removeItem(key)
    sessionStorage.removeItem(owner)
  } catch {
    // Storage is off.
  }
}

// Who is signed in on this tab. Drafts someone else left in it, like after their session ended, go.
export function draftsBelongTo(user: string) {
  try {
    const last = sessionStorage.getItem(owner)
    if (last !== null && last !== user) clearAll()
    sessionStorage.setItem(owner, user)
  } catch {
    // Storage is off, and so is keeping drafts.
  }
}

// Signing out: every draft goes, and the closing page keeps no more.
export function endDrafts() {
  ended = true
  clearAll()
}
