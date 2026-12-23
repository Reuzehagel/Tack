import { clear, createStore, delMany, setMany, values } from 'idb-keyval'
import type { Part } from '../../worker/issue-parts'

// The issue list's parts, kept in this browser (IndexedDB) between visits, so opening Tack downloads only what changed
// since. They're never shown by themselves: the first load sends their versions, and the server's answer says which still
// hold. Everyone who can sign in may read every issue, so they aren't kept per person, and go once nobody is signed in.
// The browser may have no storage, or refuse it, as in a private window: then every visit downloads the whole list.
const store = typeof indexedDB === 'undefined' ? undefined : createStore('tack-issues', 'parts')

// Some browsers never answer when their storage is broken, and the list can't wait for that.
const PATIENCE = 1000
// Parts written at once: few enough that copying them doesn't hold up the page.
const BATCH = 5

let ended = false
let writing = Promise.resolve()

export const canSave = store !== undefined

export async function savedParts<I>(): Promise<Part<I>[]> {
  if (!store) return []
  const late = new Promise<Part<I>[]>((resolve) => setTimeout(resolve, PATIENCE, []))
  return Promise.race([values<Part<I>>(store).catch(() => []), late])
}

// Saves what a load changed: the parts that are new objects, and the ones gone.
export function saveParts<I>(before: Part<I>[], after: Part<I>[]) {
  if (!store) return
  const kept = new Set(before)
  const ids = new Set(after.map((part) => part.id))
  const changed = after.filter((part) => !kept.has(part))
  const gone = before.filter((part) => !ids.has(part.id)).map((part) => part.id)
  if (changed.length === 0 && gone.length === 0) return
  writing = writing
    .then(async () => {
      if (gone.length > 0 && !ended) await delMany(gone, store)
      for (let at = 0; at < changed.length && !ended; at += BATCH) {
        await setMany(
          changed.slice(at, at + BATCH).map((part) => [part.id, part]),
          store,
        )
      }
    })
    .catch(() => undefined)
}

// Nobody is signed in any more, so nothing stays and the closing page saves nothing else.
export async function forgetParts() {
  if (!store) return
  ended = true
  const late = new Promise<void>((resolve) => setTimeout(resolve, PATIENCE))
  await Promise.race([writing.then(() => clear(store)).catch(() => undefined), late])
}

// Someone signed in on the page that had forgotten them.
export const rememberParts = () => {
  ended = false
}
