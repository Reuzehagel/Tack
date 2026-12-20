import { createPortal } from 'react-dom'
import { type Issue, updateIssue, useIssues, withSubIssues } from '@/data/issues'
import type { Ordering } from '@/data/view'
import { ordered } from './list-view'
import { type Side, dropInto, step } from './manual-order'
import { usePointerDrag } from './use-pointer-drag'

type Patch = Parameters<typeof updateIssue>[1]
// A group of the list as a drop target: a row dropped on it takes `patch`.
export type DropGroup = { id: string; label: string; issues: Issue[]; patch: Patch }

type Dragged = { issue: Issue; moving: Issue[] }
// side: which half of the row the pointer is on, or, off the rows, 'top' over the group's band and 'end' below it.
type Over = { group?: string; row?: number; side: Side | 'top' | 'end'; alt: boolean }
// What a drop does: its words for the hint, the change and where it lands.
type Plan = {
  says?: string
  note?: string
  altHint?: boolean
  group?: string
  parent?: number
  line?: { row: number; side: Side }
  apply?: () => void
}

export type RowDrag = ReturnType<ReturnType<typeof useListDrag>['row']>

const orderedBy: Record<Exclude<Ordering, 'manual'>, string> = {
  priority: 'priority',
  due: 'due date',
  updated: 'last updated',
  created: 'date created',
}

// Saves new Manual ordering places from `dropInto` or `step`; the issues that come from another group also take
// `patch`, the value of the group `into` they land in.
export function savePlaces(changes: { number: number; sortOrder: number }[], into: Issue[], patch: Patch = {}) {
  changes.forEach(({ number, sortOrder }) => updateIssue(number, into.some((one) => one.number === number) ? { sortOrder } : { ...patch, sortOrder }))
}

// Move up and Move down for an issue's menu in Manual ordering: `moving` passes the nearest issue of `group` above or
// below it. undefined in other orderings; an action is undefined when there's nothing to pass.
export function moveActions(group: Issue[], moving: Issue[], ordering: Ordering) {
  if (ordering !== 'manual') return undefined
  const action = (direction: -1 | 1) => {
    const moved = step(group, moving, direction)
    return moved && (() => savePlaces(moved.changes, group))
  }
  return { up: action(-1), down: action(1) }
}

// Rows dragged with a mouse, pen or held finger (`usePointerDrag`): onto another group to take that group's value, or with Alt held
// onto another issue to become its sub-issue. A dragged selected row moves the whole selection, in its order. In Manual
// ordering a drop lands in the gap the pointer is nearest, in its own group or another; in the other orderings the
// ordering decides where a row lands, so a drop in its own group changes nothing. A hint by the pointer says what the
// drop will do. The row's menu holds every change a drop makes but Project: Status, Priority, Assignee, Parent issue
// and, in Manual ordering, Move up and Move down.
export function useListDrag(groups: DropGroup[], ordering: Ordering) {
  const all = useIssues()
  const { drag, handlers, follow } = usePointerDrag<Dragged, Over>((under, alt, y) => {
    const group = under?.closest<HTMLElement>('[data-group]')?.dataset.group
    const row = under?.closest<HTMLElement>('[data-issue]')
    if (!group && !row) return undefined
    const box = row?.getBoundingClientRect()
    // Only Manual ordering cares which half; leaving it out elsewhere keeps the drag from redrawing at each row's middle.
    const side =
      ordering !== 'manual' ? 'end' : box ? (y < box.top + box.height / 2 ? 'before' : 'after') : under?.closest('[data-band]') ? 'top' : 'end'
    return { group, row: row ? Number(row.dataset.issue) : undefined, side, alt }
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
    if (!target) return {}
    const inTarget = (one: Issue) => target.issues.some((other) => other.number === one.number)
    const says = moving.every(inTarget)
      ? moving.length > 1
        ? `Move ${moving.length} issues here`
        : 'Move here'
      : moving.length > 1
        ? `Move ${moving.length} issues to ${target.label}`
        : `Move to ${target.label}`
    if (ordering === 'manual') {
      const drop = dropInto(target.issues, moving, over.row, over.side)
      if (!drop) return { altHint: !!parent }
      // A reorder inside the row's own group shows only the line; the group lights up when the drop changes its value.
      const group = moving.every(inTarget) ? undefined : target.id
      return { says, altHint: !!parent, group, line: drop.line, apply: () => savePlaces(drop.changes, target.issues, target.patch) }
    }
    if (inTarget(issue)) return { says: `List ordered by ${orderedBy[ordering]}`, note: 'Switch to Manual ordering to reorder', altHint: !!parent }
    // Where the row lands once it takes the group's value: the list's own ordering decides, not the pointer.
    const landed = ordered([...target.issues, { ...issue, ...target.patch } as Issue], ordering)
    const at = landed.findIndex((one) => one.number === issue.number)
    const next = landed[at + 1]
    const previous = landed[at - 1]
    return {
      says,
      altHint: !!parent,
      group: target.id,
      line: next ? { row: next.number, side: 'before' } : previous ? { row: previous.number, side: 'after' } : undefined,
      apply: () => moving.forEach((one) => updateIssue(one.number, target.patch)),
    }
  }

  const current = drag ? plan(drag.item, drag.over) : null
  // A finger has no Alt key.
  const altHint = current?.altHint && !drag?.touch
  return {
    // Spread on a row in `group` (the issues of the list it shows in): starts its drag, marks it while it's dragged or
    // about to take the drop, and gives its menu Move up and Move down.
    row: (issue: Issue, moving: Issue[], group: Issue[]) => ({
      ...handlers({ issue, moving }, (over) => plan({ issue, moving }, over).apply?.()),
      move: moveActions(group, moving, ordering),
      'data-dragging': drag?.item.moving.some((one) => one.number === issue.number) || undefined,
      'data-drop': current?.parent === issue.number || undefined,
      // A line in the gap above or below this row: where a drop now would put the dragged row.
      'data-drop-line': current?.line?.row === issue.number ? current.line.side : undefined,
    }),
    // Whether a drop now would land in this group.
    over: (group: string) => current?.group === group || undefined,
    hint:
      drag &&
      (current?.says || altHint) &&
      createPortal(
        <div
          aria-hidden="true"
          ref={follow}
          // Above a finger, which would cover it below.
          style={
            drag.touch ? { left: drag.start.x + 12, bottom: innerHeight - drag.start.y + 32 } : { left: drag.start.x + 12, top: drag.start.y + 16 }
          }
          className="pointer-events-none fixed z-50 flex max-w-72 flex-col gap-0.5 rounded-md bg-raised px-2.5 py-1.5 text-sm shadow-lg"
        >
          {current.says && <span className="font-medium text-fg">{current.says}</span>}
          {current.note && <span className="text-fg-muted">{current.note}</span>}
          {altHint && <span className="text-fg-muted">Hold Alt to add as sub-issue</span>}
        </div>,
        document.body,
      ),
  }
}
