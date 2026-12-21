// Manual ordering: each issue's `sortOrder`, lower first. A drop takes a number between its new neighbors, so moving
// one issue changes only that issue, until two neighbors are too close for a number between them.

type Placed = { number: number; sortOrder: number }
export type Side = 'before' | 'after'
// A side of the item the pointer is over, or, off the items, 'top' over the group's band and 'end' below it.
export type DropSide = Side | 'top' | 'end'

// What dropping `moving` into `group` (in its manual order) does: over the issue `row` on its `side`, or, with no row,
// at the group's top or its end. Issues being moved aren't neighbors, since they leave their places. Gives the new
// places and the line that shows where they land, or undefined when the order stays as it is.
export function dropInto(group: Placed[], moving: Placed[], row: number | undefined, side: DropSide) {
  const leaving = moving.map((issue) => issue.number)
  if (row !== undefined && leaving.includes(row)) return undefined
  const rest = group.map((issue) => issue.number).filter((number) => !leaving.includes(number))
  const at = row !== undefined && rest.includes(row) ? rest.indexOf(row) + (side === 'after' ? 1 : 0) : side === 'top' ? 0 : rest.length
  const before = rest[at] ?? null
  const changes = reposition(group, moving, before)
  if (changes.length === 0) return undefined
  const last = rest.at(-1)
  const line = before !== null ? { row: before, side: 'before' as const } : last !== undefined ? { row: last, side: 'after' as const } : undefined
  return { changes, line }
}

// Move up (-1) or down (1): the issues of `moving` in `group` go just past the nearest issue above or below them that
// stays. undefined when there's none.
export function step(group: Placed[], moving: Placed[], direction: -1 | 1) {
  const going = group.filter((issue) => moving.some((one) => one.number === issue.number))
  const edge = group.indexOf(direction < 0 ? going[0]! : going.at(-1)!)
  if (edge === -1) return undefined
  const passed = (direction < 0 ? group.slice(0, edge).reverse() : group.slice(edge + 1)).find((issue) => !going.includes(issue))
  return passed && dropInto(group, going, passed.number, direction < 0 ? 'before' : 'after')
}

// The new places for `moving`, in its order, dropped into `group` (in its manual order) before the issue `before`, or
// at the end for null. Only places that change come back, and none when the order stays as it is. When there's no
// room between the neighbors, the whole group is renumbered one apart, from its lowest place.
export function reposition(group: Placed[], moving: Placed[], before: number | null): Placed[] {
  const leaving = new Set(moving.map((issue) => issue.number))
  const rest = group.filter((issue) => !leaving.has(issue.number))
  const at = before === null ? rest.length : rest.findIndex((issue) => issue.number === before)
  if (at === -1) return []
  const order = [...rest.slice(0, at), ...moving, ...rest.slice(at)]
  if (order.length === group.length && order.every((issue, index) => issue.number === group[index]!.number)) return []

  const low = rest[at - 1]?.sortOrder
  const high = rest[at]?.sortOrder
  const count = moving.length
  const places = moving.map((_, index) =>
    low !== undefined && high !== undefined
      ? low + ((high - low) * (index + 1)) / (count + 1)
      : low !== undefined
        ? low + index + 1
        : high !== undefined
          ? high - count + index
          : index,
  )
  const fits = places.every((place, index) => place > (index === 0 ? (low ?? -Infinity) : places[index - 1]!) && place < (high ?? Infinity))
  if (fits) return moving.map((issue, index) => ({ number: issue.number, sortOrder: places[index]! }))

  // There's no room only between two issues that stay, so rest isn't empty.
  const start = Math.floor(Math.min(...rest.map((issue) => issue.sortOrder)))
  return order.flatMap((issue, index) =>
    issue.sortOrder === start + index && !leaving.has(issue.number) ? [] : [{ number: issue.number, sortOrder: start + index }],
  )
}
