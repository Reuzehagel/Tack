import { registerShortcut } from '@ui-sdk/core/shortcuts'
import { useEffect, useRef } from 'react'

export { useShortcut, useShortcutHint } from '@ui-sdk/react/shortcuts'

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
          { when: () => pending === null },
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
          { when: () => pending === first },
        ),
      )
    }

    return () => {
      clearTimeout(timer)
      offs.forEach((off) => off())
    }
  }, [keys])
}
