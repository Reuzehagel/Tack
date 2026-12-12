import { useSyncExternalStore } from 'react'
import type { Priority } from './issues'

export type Layout = 'list' | 'board'
export type Grouping = 'status' | 'priority' | 'assignee' | 'none'
export type Ordering = 'priority' | 'updated' | 'created'
export type DisplayProperty = 'priority' | 'id' | 'status' | 'labels' | 'due' | 'assignee' | 'updated'
// Overdue: still open with its due date before today. Today: due today, whatever its status.
export type DueFilter = 'overdue' | 'today'

export type ViewOptions = {
  // The board always groups by status, so it ignores grouping and collapsed.
  layout: Layout
  grouping: Grouping
  ordering: Ordering
  showCompleted: boolean
  properties: DisplayProperty[]
  filters: { priority: Priority[]; assignee: string[]; labels: string[]; due: DueFilter[] }
  collapsed: string[]
}

export const noFilters: ViewOptions['filters'] = { priority: [], assignee: [], labels: [], due: [] }

const defaults: ViewOptions = {
  layout: 'list',
  grouping: 'status',
  ordering: 'priority',
  showCompleted: true,
  properties: ['priority', 'id', 'status', 'labels', 'due', 'assignee', 'updated'],
  filters: noFilters,
  collapsed: [],
}

const KEY = 'tack-view'

function load(): ViewOptions {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ViewOptions>
    // A view saved before due dates existed has no due filter: show them, as a new view does.
    if (saved.properties && saved.filters && !('due' in saved.filters)) saved.properties = [...saved.properties, 'due']
    return { ...defaults, ...saved, filters: { ...defaults.filters, ...saved.filters } }
  } catch {
    return defaults
  }
}

let view = load()
const listeners = new Set<() => void>()

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// shortcut: one view for every list, saved in this browser; per-view settings come with saved views.
export const useView = () => useSyncExternalStore(subscribe, () => view)

export function setView(update: (current: ViewOptions) => ViewOptions) {
  view = update(view)
  localStorage.setItem(KEY, JSON.stringify(view))
  listeners.forEach((listener) => listener())
}

export const toggleIn = <T>(list: T[], item: T) =>
  list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]

export const filterCount = (options: ViewOptions) => Object.values(options.filters).reduce((count, list) => count + list.length, 0)

// The issue numbers the last list showed, top to bottom, so an issue page can step to the one above or below.
let listOrder: number[] = []
export const rememberListOrder = (numbers: number[]) => {
  listOrder = numbers
}
export const getListOrder = () => listOrder
