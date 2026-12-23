import { isApple } from '@ui-sdk/core/renderer'
import { registerShortcut } from '@ui-sdk/core/shortcuts'
import { useShortcut as useShortcutBase } from '@ui-sdk/react/shortcuts'
import { useEffect, useRef } from 'react'

export { useShortcutHint } from '@ui-sdk/react/shortcuts'

// What this device's keyboard calls Alt, for a sentence.
export const altKeyName = () => (isApple() ? 'Option' : 'Alt')

// ui-sdk holds the page's shortcuts only under a dialog. An open menu, picker or popover acts on what the page shows, so
// they wait for it to close too: J under a status picker would move to the next issue, and the pick would change that
// one. A tooltip, hover card or toast leaves them on.
const popups = ['menu', 'select', 'combobox', 'popover'].map((name) => `[data-slot=${name}-content][data-open]`).join()
const pageHasKeys = () => document.querySelector(popups) === null

// Runs `handler` on a key anywhere on the page, but not while typing or while a popup is open. `undefined` binds nothing.
export const useShortcut: typeof useShortcutBase = (keys, handler, options) => {
  useShortcutBase(keys, handler, { ...options, when: () => pageHasKeys() && (options?.when?.() ?? true) })
}

// ui-sdk binds single key combinations; this adds two-key sequences such as "g i".
// The second key only counts within a second of the first.
export function useKeySequences(sequences: Record<string, () => void>) {
  const latest = useRef(sequences)
  useEffect(() => {
    latest.current = sequences
  })
  const keys = Object.keys(sequences).join(',')

  useEffect(() => {
    let pending: string | null = null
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
          { when: () => pending === null && pageHasKeys() },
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
      clearTimeout(timer)
      offs.forEach((off) => off())
    }
  }, [keys])
}
