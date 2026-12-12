import { createPortal } from 'react-dom'
import { type Issue, updateIssue, useIssues, withSubIssues } from '@/data/issues'
import type { Ordering } from '@/data/view'
import { ordered } from './list-view'
import { usePointerDrag } from './use-pointer-drag'

// A group of the list as a drop target: a row dropped on it takes `patch`.
export type DropGroup = { id: string; label: string; issues: Issue[]; patch: Parameters<typeof updateIssue>[1] }

type Dragged = { issue: Issue; moving: Issue[] }
type Over = { group?: string; row?: number; alt: boolean }
// What a drop does: its words for the hint, the change and where it lands.
type Plan = { says?: string; altHint?: boolean; group?: string; parent?: number; line?: { row: number; side: 'before' | 'after' }; apply?: () => void }

export type RowDrag = ReturnType<ReturnType<typeof useListDrag>['row']>

const orderedBy: Record<Ordering, string> = { priority: 'priority', updated: 'last updated', created: 'date created' }

// Rows dragged with a mouse or pen (`usePointerDrag`): onto another group to take that group's value, or with Alt held
// onto another issue to become its sub-issue. A dragged selected row moves the whole selection. Rows stay in the list's
// ordering, so a drop in a row's own group changes nothing. A hint by the pointer says what the drop will do. The row's
// menu holds every change a drop makes: Status, Priority, Assignee and Parent issue.
export function useListDrag(groups: DropGroup[], ordering: Ordering) {
  const all = useIssues()
  const { drag, handlers, follow } = usePointerDrag<Dragged, Over>((under, alt) => {
    const group = under?.closest<HTMLElement>('[data-group]')?.dataset.group
    const row = under?.closest<HTMLElement>('[data-issue]')?.dataset.issue
    return group || row ? { group, row: row === undefined ? undefined : Number(row), alt } : undefined
  })

  const plan = ({ issue, moving }: Dragged, over: Over | undefined): Plan => {
    if (!over) return {}
    const onOther = over.row !== undefined && !moving.some((one) => one.number === over.row)
    const parent = onOther ? all.find((one) => one.number === over.row) : undefined
    if (parent && over.alt) {
      if (moving.some((one) => withSubIssues(all, one.number).has(parent.number))) {
        return { says: `Can't add ${moving.length > 1 ? 'an issue' : issue.key} under its own sub-issue` }
      }
      return {
        says: moving.length > 1 ? `Add ${moving.length} issues as sub-issues of ${parent.key}` : `Add as sub-issue of ${parent.key}`,
        parent: parent.number,
        apply: () =>
          moving.filter((one) => one.parentNumber !== parent.number).forEach((one) => updateIssue(one.number, { parentNumber: parent.number })),
      }
    }
    const target = groups.find((group) => group.id === over.group)
    const own = groups.find((group) => group.issues.some((one) => one.number === issue.number))
    if (target && target.id !== own?.id) {
      // Where the row lands once it takes the group's value: the list's own ordering decides, not the pointer.
      const landed = ordered([...target.issues, { ...issue, ...target.patch } as Issue], ordering)
      const at = landed.findIndex((one) => one.number === issue.number)
      const next = landed[at + 1]
      const previous = landed[at - 1]
      return {
        says: moving.length > 1 ? `Move ${moving.length} issues to ${target.label}` : `Move to ${target.label}`,
        altHint: !!parent,
        group: target.id,
        line: next ? { row: next.number, side: 'before' } : previous ? { row: previous.number, side: 'after' } : undefined,
        apply: () => moving.forEach((one) => updateIssue(one.number, target.patch)),
      }
    }
    return { says: `List ordered by ${orderedBy[ordering]}`, altHint: !!parent }
  }

  const current = drag ? plan(drag.item, drag.over) : null
  return {
    // Spread on a row: starts its drag, and marks it while it's dragged or about to take the drop.
    row: (issue: Issue, moving: Issue[]) => ({
      ...handlers({ issue, moving }, (over) => plan({ issue, moving }, over).apply?.()),
      'data-dragging': drag?.item.moving.some((one) => one.number === issue.number) || undefined,
      'data-drop': current?.parent === issue.number || undefined,
      // A line in the gap above or below this row: where a drop now would put the dragged row.
      'data-drop-line': current?.line?.row === issue.number ? current.line.side : undefined,
    }),
    // Whether a drop now would land in this group.
    over: (group: string) => current?.group === group || undefined,
    hint:
      drag &&
      current?.says &&
      createPortal(
        <div
          aria-hidden="true"
          ref={follow}
          style={{ left: drag.start.x + 12, top: drag.start.y + 16 }}
          className="pointer-events-none fixed z-50 flex max-w-72 flex-col gap-0.5 rounded-md bg-raised px-2.5 py-1.5 text-sm shadow-lg"
        >
          <span className="font-medium text-fg">{current.says}</span>
          {current.altHint && <span className="text-fg-muted">Hold Alt to add as sub-issue</span>}
        </div>,
        document.body,
      ),
  }
}
