import { createContext, useContext, useEffect } from 'react'

// The steps ⌘K has for issues (issue-commands.tsx), which a key opens directly.
export type IssuePage = 'status' | 'priority' | 'assignee' | 'labels' | 'due' | 'project' | 'parent'

// Every key that changes or copies the issue at hand, as in Linear: `_app.tsx` binds them, and ⌘K, the right-click menu
// and the list of shortcuts show them.
export const issueKeys = {
  status: { keys: 's', label: 'Change status' },
  priority: { keys: 'p', label: 'Change priority' },
  assignee: { keys: 'a', label: 'Assign to…' },
  me: { keys: 'i', label: 'Assign to me' },
  labels: { keys: 'l', label: 'Change labels' },
  due: { keys: 'shift+d', label: 'Change due date' },
  project: { keys: 'shift+p', label: 'Move to project' },
  id: { keys: 'mod+.', label: 'Copy ID' },
  link: { keys: 'mod+shift+,', label: 'Copy link' },
  branch: { keys: 'mod+shift+.', label: 'Copy git branch name' },
}
export type IssueKey = keyof typeof issueKeys

// Opens ⌘K, on a step or its first page, for these issues or the ones at hand. Provided by the app shell.
export const CommandsContext = createContext<(page?: IssuePage, issues?: number[]) => void>(() => {})
export const useOpenCommands = () => useContext(CommandsContext)

// The list's selected issues, which come before any one row.
let selected: number[] = []
export function useSelectionAtHand(numbers: number[]) {
  const key = numbers.join()
  useEffect(() => {
    selected = key ? key.split(',').map(Number) : []
    return () => {
      selected = []
    }
  }, [key])
}

// Whether the pointer moved last, or the keyboard moved the focus: focus stays on a row the pointer has long left.
let pointing = false
export function trackPointing() {
  let last = ''
  const move = (event: PointerEvent) => {
    // Chrome also sends one when the page scrolls under a still pointer.
    const place = `${event.clientX},${event.clientY}`
    if (place !== last) pointing = true
    last = place
  }
  const key = (event: KeyboardEvent) => {
    if (['Tab', 'ArrowDown', 'ArrowUp', 'j', 'k'].includes(event.key)) pointing = false
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('keydown', key, true)
  return () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('keydown', key, true)
  }
}

// The row or card a key acts on: the one under the pointer or the one with focus, whichever was used last.
export function rowAtHand(): HTMLElement | null {
  const focused = document.activeElement?.closest<HTMLElement>('main [data-issue]') ?? null
  const hovered = [...document.querySelectorAll<HTMLElement>('main [data-issue]:hover')].at(-1) ?? null
  return pointing ? (hovered ?? focused) : (focused ?? hovered)
}

// Where focus returns after ⌘K: the row it was on, which a change can have moved to another group, else the ones beside
// it, when the change took it off the list. undefined when focus was elsewhere.
export function focusAfter(): (() => HTMLElement | null) | undefined {
  const row = document.activeElement?.closest<HTMLElement>('main [data-issue]')
  if (!row) return undefined
  const all = [...document.querySelectorAll<HTMLElement>('main [data-issue]')]
  const at = all.indexOf(row)
  const numbers = [row, all[at + 1], all[at - 1]].flatMap((one) => one?.dataset.issue ?? [])
  return () => numbers.map((number) => document.querySelector<HTMLElement>(`main [data-issue="${number}"] a`)).find(Boolean) ?? null
}

// The issues a key or ⌘K acts on: the selection, else the row at hand, else the issue on screen (`open`).
export function issuesAtHand(open?: number): number[] {
  if (selected.length) return selected
  const row = rowAtHand()
  if (row) return [Number(row.dataset.issue)]
  return open === undefined ? [] : [open]
}
