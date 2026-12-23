import { clearDraft, readDraft, writeDraft } from './kept-drafts'
import { mergeText } from './merge-text'

export const AUTOSAVE_MS = 3000

// The most characters a page can still send while it closes: browsers cap those requests at 64 KB together.
export const maxOnClose = 20_000

// saved: stored just now, for the "Saved" note. failed: the last save didn't go through and the text is only here.
// conflict: someone else changed the same lines, and a person has to choose.
export type SyncState = 'idle' | 'saved' | 'failed' | 'conflict'

// Whether a text was stored. current: it wasn't, because the stored one is no longer the text it grew from, but this one.
export type Saved = boolean | { current: string }

export type TextEditing = {
  // The text on screen, given the stored text it grew from (writeMarkdown keeps that text's own words).
  read: (base: string) => string
  // Shows a text someone else stored, or both edits merged. undoable for a choice the person made.
  write: (text: string, options?: { undoable?: boolean }) => void
  // Stores the text, which grew from the stored text `base`.
  commit: (text: string, base: string) => Promise<Saved>
  onState: (state: SyncState) => void
}

type Draft = { base: string; text: string }

// Text that couldn't be stored before its page went away, kept for this tab until it is.
const drafts = {
  read: (key?: string) => (key ? readDraft<Draft>(key) : undefined),
  write: (key: string | undefined, draft: Draft) => key && writeDraft(key, draft),
  clear: (key?: string) => key && clearDraft(key),
}

// The last stored text each key showed in this tab, for an editor whose page is gone but whose image is still uploading.
const stored = new Map<string, string>()

// Keeps an editor's text and the stored text together. It saves what the person changed and nothing else, merges what
// others store meanwhile, and never lets go of a text that isn't stored.
export function createTextSync(value: string, editing: TextEditing, key?: string) {
  // The stored text the one on screen grew from.
  let base = ''
  // What was stored by others, or by us, while a save was on its way.
  let arrived: string | undefined
  let theirs: string | undefined
  let sending: string | undefined
  let again = false
  // The text of the last save, when it failed.
  let failed: string | undefined
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const setBase = (text: string) => {
    base = text
    if (key) stored.set(key, text)
  }
  setBase(value)
  const changed = () => {
    const text = editing.read(base).trim()
    return text === base.trim() ? undefined : text
  }
  const report = (saved = false) => editing.onState(theirs !== undefined ? 'conflict' : failed !== undefined ? 'failed' : saved ? 'saved' : 'idle')

  // A newer stored text: shown as it is, or merged with what the person changed.
  function receive(next: string) {
    if (sending !== undefined) {
      arrived = next
      return
    }
    // The text the server refused, which a store shows until it has the stored one again.
    if (next.trim() === failed) return
    if (next.trim() === base.trim()) {
      theirs = undefined
      return report()
    }
    const mine = changed()
    const merged = mine === undefined ? next : mergeText(base.trim(), mine, next.trim())
    if (merged === undefined) {
      theirs = next
      return report()
    }
    theirs = undefined
    if (merged !== mine) editing.write(merged)
    setBase(next)
    if (changed() === undefined) failed = undefined
    else edited()
    report()
  }

  function edited() {
    clearTimeout(timer)
    timer = setTimeout(save, AUTOSAVE_MS)
  }

  // `asked` is a save the person asked for (Ctrl+S), which confirms "Saved" even when nothing changed.
  async function save({ asked = false } = {}): Promise<void> {
    clearTimeout(timer)
    if (theirs !== undefined) return
    if (sending !== undefined) {
      again = true
      return
    }
    const text = changed()
    if (text === undefined) {
      failed = undefined
      if (!closed) drafts.clear(key)
      return report(asked)
    }
    sending = text
    const before = base
    if (closed) drafts.write(key, { base, text })
    const saved = await editing.commit(text, base).catch(() => false)
    sending = undefined
    if (typeof saved === 'object') return refused(saved.current)
    const ok = saved
    failed = ok ? undefined : text
    if (ok) {
      setBase(text)
      // Once closed, a newer editor may have left a draft of its own.
      if (!closed || drafts.read(key)?.text === text) drafts.clear(key)
    } else if (closed) drafts.write(key, { base, text: editing.read(base).trim() })
    report(ok && changed() === undefined)
    const other = arrived
    arrived = undefined
    // Our own text and the one it replaces pass by too.
    if (other !== undefined && other.trim() !== text && other !== before) receive(other)
    const repeat = again && ok
    again = false
    if (repeat) await save()
  }

  // Someone else's text was stored first: ours joins it and goes again, or a person has to choose.
  async function refused(current: string) {
    arrived = undefined
    again = false
    failed = undefined
    receive(current)
    if (theirs === undefined) return save()
    // With the page gone there's nobody to ask, so the draft asks when it's opened again.
    if (closed) drafts.write(key, { base, text: editing.read(base).trim() })
  }

  return {
    edited,
    save,
    receive,
    settle(choice: 'mine' | 'theirs') {
      if (theirs === undefined) return
      const next = theirs
      theirs = undefined
      if (choice === 'theirs') editing.write(next, { undoable: true })
      setBase(next)
      failed = undefined
      report()
      if (choice === 'mine') void save()
    },
    // Takes up a text an earlier page left unsaved.
    restore() {
      const draft = drafts.read(key)
      if (!draft) return
      setBase(draft.base)
      editing.write(draft.text)
      if (value.trim() !== draft.base.trim() && value.trim() !== draft.text) receive(value)
      void save()
    },
    // Whether closing the page now could lose text, so the browser should ask first.
    atRisk() {
      return (
        theirs !== undefined || failed !== undefined || ((sending !== undefined || changed() !== undefined) && editing.read(base).length > maxOnClose)
      )
    },
    // The page is closing: sends the text at once, and keeps it for a reload.
    leave() {
      const text = changed()
      if (text !== undefined) drafts.write(key, { base, text })
      void save()
    },
    // The editor is gone. What it holds is still stored, and stays as a draft until then.
    close() {
      closed = true
      clearTimeout(timer)
      const text = changed()
      if (text === undefined) return
      drafts.write(key, { base, text })
      void save()
    },
    // An image finished uploading after the page went away: stores it into the text as it is by now.
    late() {
      const now = key === undefined ? undefined : stored.get(key)
      if (now !== undefined && now !== base) receive(now)
      clearTimeout(timer)
      void save()
    },
  }
}

export type TextSync = ReturnType<typeof createTextSync>
