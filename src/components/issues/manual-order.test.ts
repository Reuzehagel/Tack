import { expect, test } from 'vitest'
import { dropInto, reposition, step } from './manual-order'

const at = (...places: number[]) => places.map((sortOrder, index) => ({ number: index + 1, sortOrder }))

test('a drop between two issues takes the midpoint', () => {
  const group = at(1, 2, 3)
  expect(reposition(group, [group[2]!], 2)).toEqual([{ number: 3, sortOrder: 1.5 }])
})

test('a drop at the top or the end goes one past the edge', () => {
  const group = at(1, 2, 3)
  expect(reposition(group, [group[2]!], 1)).toEqual([{ number: 3, sortOrder: 0 }])
  expect(reposition(group, [group[0]!], null)).toEqual([{ number: 1, sortOrder: 4 }])
  expect(reposition([], [{ number: 9, sortOrder: 7 }], null)).toEqual([{ number: 9, sortOrder: 0 }])
})

test('several issues keep their order, spread evenly between the neighbors', () => {
  const group = at(1, 2, 3, 4)
  expect(reposition(group, [group[3]!, group[2]!], 2)).toEqual([
    { number: 4, sortOrder: 1 + 1 / 3 },
    { number: 3, sortOrder: 1 + 2 / 3 },
  ])
  expect(reposition(group, [group[1]!, group[0]!], null)).toEqual([
    { number: 2, sortOrder: 5 },
    { number: 1, sortOrder: 6 },
  ])
})

test('an issue from another group lands among this one', () => {
  expect(reposition(at(1, 2), [{ number: 9, sortOrder: -40 }], 2)).toEqual([{ number: 9, sortOrder: 1.5 }])
})

test('a drop that keeps the order changes nothing', () => {
  const group = at(1, 2, 3)
  expect(reposition(group, [group[1]!], 3)).toEqual([])
  expect(reposition(group, [group[2]!], null)).toEqual([])
})

test('neighbors too close for a midpoint renumber the group from its lowest place', () => {
  const close = 1 + Number.EPSILON
  const group = [
    { number: 1, sortOrder: 0.5 },
    { number: 2, sortOrder: 1 },
    { number: 3, sortOrder: close },
    { number: 4, sortOrder: 9 },
  ]
  expect(reposition(group, [group[3]!], 3)).toEqual([
    { number: 1, sortOrder: 0 },
    { number: 4, sortOrder: 2 },
    { number: 3, sortOrder: 3 },
  ])
})

test('repeated drops into the same gap end in a renumber, never in a tie', () => {
  let group = at(1, 2, 3)
  let renumbered = false
  // The last issue goes between the first two again and again, halving that gap each time.
  for (let drop = 0; drop < 80; drop++) {
    const changes = reposition(group, [group[2]!], group[1]!.number)
    renumbered ||= changes.length > 1
    group = group.map((issue) => changes.find((change) => change.number === issue.number) ?? issue).sort((a, b) => a.sortOrder - b.sortOrder)
    expect(new Set(group.map((issue) => issue.sortOrder)).size).toBe(3)
  }
  expect(renumbered).toBe(true)
})

test('a drop over a row lands on the side of it the pointer is on, past the rows being moved', () => {
  const group = at(1, 2, 3, 4)
  const second = [group[1]!]
  expect(dropInto(group, second, 4, 'before')).toEqual({ changes: [{ number: 2, sortOrder: 3.5 }], line: { row: 4, side: 'before' } })
  // Below row 1 is row 3 once row 2 leaves: the same slot as above row 3.
  expect(dropInto(group, [group[3]!], 1, 'after')).toEqual(dropInto(group, [group[3]!], 2, 'before'))
  expect(dropInto(group, second, 4, 'after')).toEqual({ changes: [{ number: 2, sortOrder: 5 }], line: { row: 4, side: 'after' } })
  expect(dropInto(group, second, undefined, 'top')).toEqual({ changes: [{ number: 2, sortOrder: 0 }], line: { row: 1, side: 'before' } })
  // Over a row being moved, or where it already is: nothing changes.
  expect(dropInto(group, second, 2, 'after')).toBeUndefined()
  expect(dropInto(group, second, 3, 'before')).toBeUndefined()
  expect(dropInto([], [{ number: 9, sortOrder: 0 }], undefined, 'end')).toEqual({ changes: [{ number: 9, sortOrder: 0 }], line: undefined })
})

test('move up and down pass the nearest issue that stays', () => {
  const group = at(1, 2, 3, 4)
  expect(step(group, [group[2]!], -1)?.changes).toEqual([{ number: 3, sortOrder: 1.5 }])
  expect(step(group, [group[1]!], 1)?.changes).toEqual([{ number: 2, sortOrder: 3.5 }])
  expect(step(group, [group[0]!], -1)).toBeUndefined()
  expect(step(group, [group[3]!], 1)).toBeUndefined()
  // A selection moves together, keeping its order, and issues outside the group stay out of it.
  expect(step(group, [group[1]!, group[2]!, { number: 9, sortOrder: 0 }], -1)?.changes).toEqual([
    { number: 2, sortOrder: -1 },
    { number: 3, sortOrder: 0 },
  ])
})
