import { useSyncExternalStore } from 'react'
import type { priorities, statuses } from '../../worker/issue-input'
import { createListeners } from './store'

export type Layout = 'list' | 'board' | 'calendar'
export type Grouping = 'status' | 'priority' | 'assignee' | 'project' | 'none'
export type Ordering = 'manual' | 'priority' | 'due' | 'updated' | 'created'
export type DisplayProperty = 'priority' | 'id' | 'status' | 'labels' | 'project' | 'due' | 'assignee' | 'created' | 'updated'
// Which done and canceled issues show: all of them, the ones finished in the past week, or none.
export type Completed = 'all' | 'week' | 'none'
// Overdue: still open with its due date before today. Today: due today, whatever its status.
export type DueFilter = 'overdue' | 'today'

export type ViewOptions = {
  // The board always groups by status and the calendar by due date, so both ignore grouping, subGrouping,
  // showEmptyGroups and collapsed; the calendar ignores properties too.
  layout: Layout
  grouping: Grouping
  // Groups inside each group. 'none', or the same field as grouping, nests nothing.
  subGrouping: Grouping
  ordering: Ordering
  completed: Completed
  showSubIssues: boolean
  showEmptyGroups: boolean
  properties: DisplayProperty[]
  // project holds project ids.
  filters: {
    status: (typeof statuses)[number][]
    priority: (typeof priorities)[number][]
    assignee: string[]
    labels: string[]
    project: number[]
    due: DueFilter[]
  }
  // The fields whose picked values hide the issues that have them ("is not") instead of showing only those.
  excluded: FilterField[]
  collapsed: string[]
}

export type FilterField = keyof ViewOptions['filters']

export const noFilters: ViewOptions['filters'] = { status: [], priority: [], assignee: [], labels: [], project: [], due: [] }

const defaults: ViewOptions = {
  layout: 'list',
  grouping: 'status',
  subGrouping: 'none',
  ordering: 'priority',
  completed: 'week',
  showSubIssues: true,
  showEmptyGroups: false,
  properties: ['priority', 'id', 'status', 'labels', 'due', 'assignee', 'updated'],
  filters: noFilters,
  excluded: [],
  collapsed: [],
}

const KEY = 'tack-view'

// Reads a saved view, filling in what older versions of Tack didn't save.
export function load(json: string | null): ViewOptions {
  try {
    const { showCompleted, ...saved } = JSON.parse(json ?? '{}') as Partial<ViewOptions> & { showCompleted?: boolean }
    // A view saved before due dates existed has no due filter: show them, as a new view does.
    if (saved.properties && saved.filters && !('due' in saved.filters)) saved.properties = [...saved.properties, 'due']
    // The "Show completed issues" switch became the completed setting.
    if (showCompleted !== undefined && saved.completed === undefined) saved.completed = showCompleted ? 'all' : 'none'
    return { ...defaults, ...saved, filters: { ...defaults.filters, ...saved.filters } }
  } catch {
    return defaults
  }
}

// No localStorage outside a browser, as in the node tests that import the issue store (it follows label renames here).
let view = load(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY))
const { notify, subscribe } = createListeners()

// shortcut: one view for every list, saved in this browser; per-view settings come with saved views.
export const useView = () => useSyncExternalStore(subscribe, () => view)

export function setView(update: (current: ViewOptions) => ViewOptions) {
  const next = update(view)
  if (next === view) return
  view = next
  localStorage.setItem(KEY, JSON.stringify(view))
  notify()
}

export const toggleIn = <T>(list: T[], item: T) => (list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item])

// Picks or unpicks one of a field's values. A field's first pick is always "is": one emptied by the menu, or by a
// label deleted from under it, doesn't come back as "is not".
export const toggleFilter = <F extends FilterField>(options: ViewOptions, field: F, value: ViewOptions['filters'][F][number]): ViewOptions => {
  const before = options.filters[field] as unknown[]
  const values = toggleIn(before, value)
  return {
    ...options,
    filters: { ...options.filters, [field]: values },
    excluded: before.length === 0 || values.length === 0 ? options.excluded.filter((one) => one !== field) : options.excluded,
  }
}

export const toggleExcluded = (options: ViewOptions, field: FilterField): ViewOptions => ({ ...options, excluded: toggleIn(options.excluded, field) })

export const clearFilter = (options: ViewOptions, field: FilterField): ViewOptions => ({
  ...options,
  filters: { ...options.filters, [field]: [] },
  excluded: options.excluded.filter((one) => one !== field),
})

export const clearFilters = (options: ViewOptions): ViewOptions => ({ ...options, filters: noFilters, excluded: [] })

export const filterCount = (options: ViewOptions) => Object.values(options.filters).reduce((count, list) => count + list.length, 0)

// The issue numbers the last list showed, top to bottom, so an issue page can step to the one above or below.
let listOrder: number[] = []
export const rememberListOrder = (numbers: number[]) => {
  listOrder = numbers
}
export const getListOrder = () => listOrder
