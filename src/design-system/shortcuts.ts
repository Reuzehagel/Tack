import { isApple } from '@ui-sdk/core/renderer'
import { registerShortcut } from '@ui-sdk/core/shortcuts'
import { useShortcut as useShortcutBase } from '@ui-sdk/react/shortcuts'
import { useEffect, useRef, useSyncExternalStore } from 'react'

export { useShortcutHint } from '@ui-sdk/react/shortcuts'

// What this device's keyboard calls Alt, for a sentence.
export const altKeyName = () => (isApple() ? 'Option' : 'Alt')

// ui-sdk holds the page's shortcuts only under a dialog. An open menu, picker or popover acts on what the page shows, so
// they wait for it to close too: J under a status picker would move to the next issue, and the pick would change that
// one. A tooltip, hover card or toast leaves them on.
const popups = ['menu', 'select', 'combobox', 'popover'].map((name) => `[data-slot=${name}-content][data-open]`).join()
const pageHasKeys = () => document.querySelector(popups) === null

// Whether keys typed without Ctrl or ⌘ do anything: yours, saved in this browser. Speech input types letters, and a
// stray one shouldn't change an issue, so WCAG 2.1.4 asks for a way to turn them off.
const CHARACTER_KEYS = 'tack-character-keys'
const characterKeysOn = () => localStorage.getItem(CHARACTER_KEYS) !== 'off'
const watchers = new Set<() => void>()
const watch = (watcher: () => void) => {
  watchers.add(watcher)
  window.addEventListener('storage', watcher)
  return () => {
    watchers.delete(watcher)
    window.removeEventListener('storage', watcher)
  }
}
export const useCharacterKeys = () => useSyncExternalStore(watch, characterKeysOn)
export function setCharacterKeys(on: boolean) {
  localStorage.setItem(CHARACTER_KEYS, on ? 'on' : 'off')
  watchers.forEach((watcher) => watcher())
}

// "s" and "shift+d" are; "mod+k", "Escape" and "ArrowDown" aren't.
const isCharacterKey = (keys: string) => /^(shift\+)?.$/.test(keys)

// The first key of a sequence like "g i", for a second after it's pressed: the key after it is the sequence's.
let pending: string | null = null

const runs = (keys: string) => pageHasKeys() && pending === null && (!isCharacterKey(keys) || characterKeysOn())

// Runs `handler` on a key anywhere on the page, but not while typing or while a popup is open. `undefined` binds nothing.
export const useShortcut: typeof useShortcutBase = (keys, handler, options) => {
  useShortcutBase(keys, handler, { ...options, when: () => runs(String(keys)) && (options?.when?.() ?? true) })
}

// The same for a table of keys, each while `when` says so.
export function useShortcuts(handlers: Record<string, () => void>, when: () => boolean) {
  const latest = useRef({ handlers, when })
  useEffect(() => {
    latest.current = { handlers, when }
  })
  const all = Object.keys(handlers).join(' ')
  useEffect(() => {
    const offs = all
      .split(' ')
      .map((keys) => registerShortcut(keys, () => latest.current.handlers[keys]?.(), { when: () => runs(keys) && latest.current.when() }))
    return () => offs.forEach((off) => off())
  }, [all])
}

const names: Record<string, [apple: string, other: string]> = {
  mod: ['⌘', 'Ctrl'],
  shift: ['⇧', 'Shift'],
  alt: ['⌥', 'Alt'],
  arrowdown: ['↓', '↓'],
  arrowup: ['↑', '↑'],
  escape: ['esc', 'Esc'],
  enter: ['↵', 'Enter'],
}
// Each key of a shortcut ("mod+shift+.") or a sequence ("g i") as this device's keyboard names it, one per Kbd.
export const keyLabels = (keys: string) =>
  keys.split(/[ +]/).map((key) => names[key.toLowerCase()]?.[isApple() ? 0 : 1] ?? (key.length === 1 ? key.toUpperCase() : key))

// ui-sdk binds single key combinations; this adds two-key sequences such as "g i".
// The second key only counts within a second of the first.
export function useKeySequences(sequences: Record<string, () => void>) {
  const latest = useRef(sequences)
  useEffect(() => {
    latest.current = sequences
  })
  const keys = Object.keys(sequences).join(',')

  useEffect(() => {
    let timer = 0
    const offs: (() => void)[] = []
    const pairs = keys.split(',').map((sequence) => sequence.split(' ') as [string, string])

    for (const first of new Set(pairs.map(([first]) => first))) {
      offs.push(
        registerShortcut(
          first,
          () => {
            pending = first
            clearTimeout(timer)
            timer = window.setTimeout(() => (pending = null), 1000)
          },
          { when: () => runs(first) },
        ),
      )
    }
    for (const [first, second] of pairs) {
      offs.push(
        registerShortcut(
          second,
          () => {
            pending = null
            latest.current[`${first} ${second}`]?.()
          },
          { when: () => pending === first && pageHasKeys() },
        ),
      )
    }

    return () => {
      pending = null
      clearTimeout(timer)
      offs.forEach((off) => off())
    }
  }, [keys])
}
